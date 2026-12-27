// Full, versioned copies of LifeOS records. Restores use the same conflict and
// write-ahead guarantees as editing. Other Obsidian notes never enter a snapshot.
use super::*;
use chrono::Utc;
use std::collections::HashMap;
use std::io::{BufWriter, Write};

#[derive(serde::Serialize)]
struct Checkpoint<'a, T> {
    checksum: String,
    records: &'a [T],
}

impl Vault {
    fn read_checkpoint(path: &Path) -> Result<Vec<Value>> {
        let mut file: Value = serde_json::from_slice(&fs::read(path).map_err(err)?).map_err(err)?;
        let Some(Value::Array(records)) = file.get_mut("records").map(Value::take) else {
            return Err("无效的快照内容".into());
        };
        if file["checksum"] != hash(serde_json::to_vec(&records).map_err(err)?) {
            return Err("快照校验失败".into());
        }
        Ok(records)
    }
    /// Offline rescue when a damaged source prevents the normal library from opening.
    /// Only read a selected local checkpoint and only ever add a new subfolder.
    pub fn recover_copy(data_dir: &Path, checkpoint: &Path, destination: &Path) -> Result<PathBuf> {
        let root = data_dir.canonicalize().map_err(err)?.join("vaults");
        let src = checkpoint.canonicalize().map_err(err)?;
        let parent = src.parent().ok_or("快照路径有误")?;
        if !src.starts_with(&root)
            || parent.file_name().is_none_or(|s| s != "versions")
            || !src.is_file()
            || !src
                .file_name()
                .is_some_and(|n| n.to_string_lossy().starts_with("life-"))
        {
            return Err("请选择此设备上 LifeOS 的 versions 目录中的历史快照".into());
        }
        let records = Self::read_checkpoint(&src)?;
        let assets = covers::ids(&records);
        let dest = destination.canonicalize().map_err(err)?;
        if dest.starts_with(&root) || fs::read_dir(&dest).map_err(err)?.next().is_some() {
            return Err("请选择一个空文件夹".into());
        }
        let folder = tempfile::Builder::new()
            .prefix("LifeOS-Recovered-")
            .tempdir_in(dest)
            .map_err(err)?;
        let mut vault = Vault::open(folder.path().to_owned(), data_dir.to_owned())?;
        vault.snapshot()?;
        covers::transfer(&assets, parent, true, &vault.root, false)?;
        let result = vault.save(vault.revision.clone(), records)?;
        if vault.rebuild()?["records"] != result["records"] {
            return Err("恢复副本校验失败".into());
        }
        Ok(folder.keep())
    }
    fn versions(&self) -> Result<PathBuf> {
        let dir = self.cache.join("versions");
        store::ensure_directory(&dir)?;
        Ok(dir)
    }
    fn version_file(&self, id: &str) -> Result<PathBuf> {
        if !id.starts_with("life-")
            || !id.ends_with(".json")
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-.".contains(&b))
        {
            return Err("无效的快照名称".into());
        }
        let path = self.versions()?.join(id);
        if path.is_symlink() || !path.is_file() {
            return Err("无法读取快照".into());
        }
        Ok(path)
    }
    fn checkpoints(&self) -> Result<Vec<String>> {
        let mut names: Vec<String> = vec![];
        for e in fs::read_dir(self.versions()?).map_err(err)? {
            let name = e.map_err(err)?.file_name().to_string_lossy().into_owned();
            if self.version_file(&name).is_ok() {
                names.push(name)
            }
        }
        names.sort_unstable_by(|a, b| b.cmp(a));
        Ok(names)
    }
    fn checkpoint<T: serde::Serialize + std::borrow::Borrow<Value>>(
        &self,
        records: &[T],
        why: &str,
    ) -> Result<String> {
        // Keep binary objects alongside the versions, once per hash. The checked
        // records are the manifest, including past covers and recalled editions.
        let assets = covers::ids(records);
        covers::transfer(&assets, &self.root, false, &self.versions()?, true)?;
        let name = format!("life-{}-{why}-", Utc::now().format("%Y%m%dT%H%M%S%3f"));
        let mut file = tempfile::Builder::new()
            .prefix(&name)
            .suffix(".json")
            .tempfile_in(self.versions()?)
            .map_err(err)?;
        let checksum = hash(serde_json::to_vec(records).map_err(err)?);
        // Keep the original JSON and checksum, but avoid cloning the full vault
        // and issuing a system call for every key, separator and scalar.
        {
            let mut out = BufWriter::new(&mut file);
            serde_json::to_writer(&mut out, &Checkpoint { checksum, records }).map_err(err)?;
            out.flush().map_err(err)?;
        }
        file.as_file().sync_all().map_err(err)?;
        let path = file.keep().map_err(err)?.1;
        Ok(path.file_name().unwrap().to_string_lossy().into_owned())
    }
    pub(super) fn before_upgrade(&self, records: &[Value]) -> Result<()> {
        let marker = self
            .cache
            .join(concat!("release-", env!("CARGO_PKG_VERSION")));
        if !marker.try_exists().map_err(err)? {
            if !records.is_empty() {
                self.checkpoint(records, "upgrade")?;
            }
            File::create_new(marker).map_err(err)?;
        }
        Ok(())
    }
    pub fn history(&mut self, action: &str, id: &str, expected: &str) -> Result<Value> {
        let guard = self.lock()?;
        if action == "list" {
            return Ok(json!(self.checkpoints()?));
        }
        if action == "remove" {
            fs::remove_file(self.version_file(id)?).map_err(err)?;
            return Ok(json!(true));
        }
        let files = store::scan(&self.root)?;
        if self.version(&files) != expected || expected != self.revision {
            return Err("资料库已改变，请重新读取后再操作".into());
        }
        // An explicit integrity check always reparses the source files.
        if action == "check" {
            let docs = markdown::parse(&files)?;
            let all: Vec<_> = docs
                .iter()
                .flat_map(|(shard, doc)| doc.rows(shard))
                .collect();
            covers::verify(&covers::ids(&all), &self.root, false)?;
            let count = all.len();
            return Ok(json!({"files":docs.len(),"records":count}));
        }
        // The full scan above (including file hashes) has matched the open
        // revision. Only reuse parsed Markdown, never the SQLite index.
        if self.parsed.is_none() {
            self.parsed = Some(markdown::parse(&files)?);
        }
        let docs = self.parsed.as_ref().ok_or("无法读取资料库")?;
        let rows = || docs.iter().flat_map(|(shard, doc)| doc.rows(shard));
        if matches!(action, "backup" | "auto") {
            if action == "auto" {
                let days = rows()
                    .find(|r| r["kind"] == "settings")
                    .and_then(|r| r["backupDays"].as_i64())
                    .unwrap_or(0);
                if !(1..=365).contains(&days) {
                    return Ok(json!(false));
                }
                let since = format!(
                    "life-{}",
                    (Utc::now() - chrono::Duration::days(days)).format("%Y%m%dT%H%M%S")
                );
                if self.checkpoints()?.iter().any(|n| n >= &since) {
                    return Ok(json!(false));
                }
            }
            let current: Vec<_> = rows().collect();
            let why = if action == "auto" { "auto" } else { "manual" };
            return Ok(json!(self.checkpoint(&current, why)?));
        }
        if !matches!(action, "preview" | "restore") {
            return Err("未知的快照操作".into());
        }
        let current: Vec<_> = rows().collect();
        let mut records = Self::read_checkpoint(&self.version_file(id)?)?;
        let images = covers::ids(&records);
        covers::verify(&images, &self.versions()?, true)?;
        let current_ids: std::collections::HashSet<_> =
            current.iter().filter_map(|r| r["id"].as_str()).collect();
        let mut changes:Vec<Value>=records.iter().filter(|r|!current_ids.contains(r["id"].as_str().unwrap_or("")))
           .map(|row|json!({"op":"重新加入","kind":row["kind"],"title":row["title"].as_str().or(row["name"].as_str()).unwrap_or("")})).collect();
        let by_id: HashMap<_, _> = records
            .iter()
            .enumerate()
            .map(|(i, row)| (row["id"].as_str().unwrap_or_default().to_string(), i))
            .collect();

        let stamp = Utc::now().to_rfc3339();
        for &row in &current {
            let prev = by_id.get(row["id"].as_str().unwrap_or_default());
            if prev.is_some_and(|&i| &records[i] == row) {
                continue;
            }
            let mut op = "还原";
            if prev.is_none() {
                let mut copy = row.clone();
                if row["kind"] == "settings" {
                    op = "保留当前配置"
                } else {
                    copy["deleted_at"] = json!(stamp);
                    op = "移入回收站"
                }
                records.push(copy);
            }
            changes.push(json!({"op":op,"kind":row["kind"],"title":row["title"].as_str().or(row["name"].as_str()).unwrap_or("")}));
        }
        // Rendering the proposed changes must never mutate the live documents.
        let writes = markdown::update(&mut docs.clone(), &records, &files)?.writes;
        if action == "preview" {
            return Ok(
                json!({"covers":images.len(),"changes":changes,"files":writes.keys().collect::<Vec<_>>(),"count":records.len()}),
            );
        }
        covers::transfer(&images, &self.versions()?, true, &self.root, false)?;
        self.checkpoint(&current, "restore")?;
        drop(guard);
        self.save(expected.to_owned(), records)
    }

    pub fn copy_to(&self, folder: &Path, expected: &str) -> Result<usize> {
        let _guard = self.lock()?;
        let path = folder.canonicalize().map_err(err)?;
        if path.starts_with(&self.root)
            || path.starts_with(&self.cache)
            || fs::read_dir(&path).map_err(err)?.next().is_some()
        {
            return Err("请选择资料库外的空文件夹".into());
        }
        let files = store::scan(&self.root)?;
        if self.version(&files) != expected {
            return Err("原始资料已修改，请重新读取".into());
        }
        let docs = markdown::parse(&files)?;
        let temp = tempfile::tempdir_in(&path).map_err(err)?;
        for doc in docs.values() {
            let dest = temp.path().join(&doc.path);
            fs::create_dir_all(dest.parent().ok_or("路径无效")?).map_err(err)?;
            let mut copy = File::create_new(&dest).map_err(err)?;
            copy.write_all(files[&doc.path].text.as_bytes())
                .map_err(err)?;
            copy.sync_all().map_err(err)?;
        }
        let assets = covers::ids(&markdown::records(&docs));
        covers::transfer(&assets, &self.root, false, temp.path(), false)?;
        covers::verify(&assets, temp.path(), false)?;
        let verify = store::scan(temp.path())?;
        if markdown::records(&markdown::parse(&verify)?) != markdown::records(&docs) {
            return Err("副本校验失败".into());
        }
        let dest = tempfile::Builder::new()
            .prefix("LifeOS-")
            .tempdir_in(&path)
            .map_err(err)?;
        // A dedicated empty subfolder avoids replacing a concurrently created file.
        for item in fs::read_dir(temp.path()).map_err(err)? {
            let child = item.map_err(err)?;
            fs::rename(child.path(), dest.path().join(child.file_name())).map_err(err)?;
        }
        let _path = dest.keep();
        Ok(docs.len())
    }
}
