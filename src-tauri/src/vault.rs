//! One selected Vault. Markdown is authoritative; SQLite and the last observed
//! revision can both be discarded without losing any user records.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    path::{Path, PathBuf},
};

mod covers;
mod finance;
mod history;
mod index;
mod markdown;
mod store;
#[cfg(all(test, local_tests))]
mod tests {
    include!("vault/tests.rs");
}

type Result<T> = std::result::Result<T, String>;
type Files = BTreeMap<PathBuf, Source>;

#[derive(Clone)]
struct Source {
    text: String,
    hash: String,
    modified: u128,
}

fn hash(input: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(input))
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// Keep the same validation order and errors regardless of scheduling. Spread
// adjacent shards (e.g. large monthly ledgers) over separate workers. Small
// vaults need no threads, and a spawn failure falls back to local work.
fn map_files<'a, T: Sync, U: Send>(
    items: &'a [T],
    process: impl Fn(&'a T) -> U + Sync,
) -> Result<Vec<U>> {
    let lanes = if items.len() < 64 {
        1
    } else {
        std::thread::available_parallelism().map_or(1, |n| n.get().min(4))
    };
    if lanes == 1 {
        return Ok(items.iter().map(process).collect());
    }
    let run = |i| {
        items
            .iter()
            .enumerate()
            .skip(i)
            .step_by(lanes)
            .map(|(index, item)| (index, process(item)))
            .collect::<Vec<_>>()
    };
    std::thread::scope(|scope| {
        let mut workers = Vec::new();
        for i in 1..lanes {
            let worker = std::thread::Builder::new().spawn_scoped(scope, move || run(i));
            workers.push((i, worker));
        }
        let mut output = run(0);
        for (i, worker) in workers {
            match worker {
                Ok(handle) => {
                    output.extend(handle.join().map_err(|_| "读取资料库时工作线程意外中断")?)
                }
                Err(_) => output.extend(run(i)),
            }
        }
        output.sort_unstable_by_key(|(i, _)| *i);
        Ok(output.into_iter().map(|(_, result)| result).collect())
    })
}

pub struct Vault {
    root: PathBuf,
    cache: PathBuf,
    revision: String,
    // Only this open vault's last parsed revision. A fresh scan must still
    // match before each write, including changes outside the YAML header.
    parsed: Option<markdown::Documents>,
}

impl Vault {
    pub fn open(root: PathBuf, data_dir: PathBuf) -> Result<Self> {
        let root = root
            .canonicalize()
            .map_err(|e| format!("无法打开资料库：{e}"))?;
        if !root.is_dir() {
            return Err("请选择 Obsidian 资料库目录".into());
        }
        fs::create_dir_all(&data_dir).map_err(err)?;
        let caches = data_dir.canonicalize().map_err(err)?.join("vaults");
        store::ensure_directory(&caches)?;
        let cache = caches.join(hash(root.as_os_str().as_encoded_bytes()));
        store::ensure_directory(&cache)?;
        let vault = Self {
            root,
            cache,
            revision: String::new(),
            parsed: None,
        };
        let _guard = vault.lock()?;
        Ok(vault)
    }

    /// Restrict Finder requests to the selected vault or its own backup history.
    pub fn directory(&self, backups: bool) -> Result<PathBuf> {
        let path = if backups {
            let folder = self.cache.join("backups");
            store::ensure_directory(&folder)?;
            folder
        } else {
            self.root.clone()
        };
        if !path.is_dir() || path.canonicalize().map_err(err)? != path {
            return Err("目录已移动，请重新打开资料库".into());
        }
        Ok(path)
    }

    fn lock(&self) -> Result<File> {
        if self.cache.canonicalize().map_err(err)? != self.cache {
            return Err("本地索引目录已变更，请检查资料库".into());
        }
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(self.cache.join("write.lock"))
            .map_err(err)?;
        lock.try_lock()
            .map_err(|_| "资料库正由另一个 LifeOS 窗口更新，请稍后重试")?;
        store::recover(&self.root, &self.cache)?;
        Ok(lock)
    }

    fn version(&self, files: &Files) -> String {
        let mut sha = Sha256::new();
        // A cache produced before the current record checks must be rebuilt.
        sha.update(b"lifeos-index-v3\0");
        sha.update(self.root.as_os_str().as_encoded_bytes());
        for (path, src) in files {
            sha.update([0]);
            sha.update(path.as_os_str().as_encoded_bytes());
            sha.update(src.hash.as_bytes());
            sha.update(src.modified.to_le_bytes());
        }
        format!("{:x}", sha.finalize())
    }

    /// A poll must never advance the revision of a form being edited.
    pub fn changed(&self) -> Result<bool> {
        let _guard = self.lock()?;
        Ok(self.version(&store::scan(&self.root)?) != self.revision)
    }

    pub fn snapshot(&mut self) -> Result<Value> {
        self.read(false)
    }

    pub fn rebuild(&mut self) -> Result<Value> {
        self.read(true)
    }

    fn read(&mut self, force: bool) -> Result<Value> {
        let _guard = self.lock()?;
        let files = store::scan(&self.root)?;
        let revision = self.version(&files);
        if !force {
            if let Ok(records) = index::load(&self.cache, &revision) {
                self.before_upgrade(&records)?;
                return Ok(self.response(revision, records));
            }
        }
        let docs = markdown::parse(&files)?;
        let records = markdown::records(&docs);
        self.before_upgrade(&records)?;
        let prepared = index::prepare(&self.cache, &docs);
        Ok(self.index(&files, docs, records, prepared))
    }

    fn response(&mut self, revision: String, records: Vec<Value>) -> Value {
        if revision != self.revision {
            self.parsed = None;
        }
        self.revision = revision;
        // json! serializes its arguments by reference. Move the owned array
        // into the snapshot instead of copying every field a second time.
        let mut snapshot = json!({"revision": self.revision, "root": self.root});
        snapshot["records"] = Value::Array(records);
        snapshot
    }

    fn index(
        &mut self,
        files: &Files,
        docs: markdown::Documents,
        records: Vec<Value>,
        prepared: Result<index::Prepared>,
    ) -> Value {
        let revision = self.version(files);
        let result = prepared.and_then(|db| db.publish(&self.cache, &revision, files, &docs));
        let mut response = self.response(revision, records);
        self.parsed = Some(docs);
        if let Err(e) = result {
            // A committed Markdown write must never be retried as a new record
            // just because its disposable cache could not be updated.
            response["warning"] = json!(format!("已读取 Markdown，但索引更新失败，请重建：{e}"));
        }
        response
    }

    pub fn save(&mut self, expected: String, records: Vec<Value>) -> Result<Value> {
        self.save_inner(expected, records, false)
    }

    /// Only return null before changing anything: on a stale base, the caller
    /// must submit the full draft so conflict recovery retains the user's copy.
    pub fn save_edits(&mut self, expected: String, edits: Vec<Value>) -> Result<Value> {
        self.save_inner(expected, edits, true)
    }

    fn save_inner(
        &mut self,
        expected: String,
        mut records: Vec<Value>,
        partial: bool,
    ) -> Result<Value> {
        let _guard = self.lock()?;
        let mut files = match store::scan(&self.root) {
            Ok(files) => files,
            Err(_) if partial => return Ok(Value::Null),
            Err(e) => return Err(store::conflict(&self.cache, &records, &e)),
        };
        if expected != self.revision || self.version(&files) != expected {
            if partial {
                return Ok(Value::Null);
            }
            return Err(store::conflict(
                &self.cache,
                &records,
                "资料库已在其他窗口或 Obsidian 中更改",
            ));
        }
        // Take ownership so an error in validation or commit discards the
        // working copy. The next write will then reparse the source files.
        let mut docs = match self.parsed.take() {
            Some(docs) => docs,
            None => markdown::parse(&files)?,
        };
        let markdown::Changes { writes, order } = if partial {
            let (changes, receipt) = markdown::edit(&mut docs, &records, &files)?;
            records = receipt;
            changes
        } else {
            markdown::update(&mut docs, &records, &files)?
        };
        // On larger saves, prepare the disposable index while backing up
        // and atomically replacing the Markdown. Never publish it before a
        // successful commit, or report an index failure as a failed save.
        let prepare = || index::prepare(&self.cache, &docs);
        let prepared = if writes.is_empty() {
            None
        } else {
            let (committed, built) = std::thread::scope(|scope| {
                let worker = if records.len() >= 512 {
                    std::thread::Builder::new()
                        .spawn_scoped(scope, prepare)
                        .ok()
                } else {
                    None
                };
                let committed = store::commit(&self.root, &self.cache, &mut files, writes);
                let built =
                    worker.map(|w| w.join().unwrap_or_else(|_| Err("索引线程意外中断".into())));
                (committed, built)
            });
            if let Err(e) = committed {
                // A conflict copy must include the whole proposed draft, in
                // the renderer's input order, even when the reply uses IDs.
                if partial {
                    for (&i, row) in order.iter().zip(markdown::records(&docs)) {
                        records[i] = row;
                    }
                }
                return Err(store::conflict(&self.cache, &records, &e));
            }
            built
        };
        let prepared = prepared.unwrap_or_else(prepare);
        // Reuse the validated input. A full deep copy of the entire vault on
        // each small edit otherwise dominates the response allocation.
        let committed = order.into_iter().map(|i| records[i].take()).collect();
        Ok(self.index(&files, docs, committed, prepared))
    }
}
