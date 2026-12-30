//! Optimistic conflict detection and a rollback journal. All paths below
//! root are relative, including those found in a pending recovery manifest.
use super::*;
use serde::{Deserialize, Serialize};
use std::{
    io::{ErrorKind, Read, Write},
    path::Component,
    time::UNIX_EPOCH,
};
use tempfile::NamedTempFile;
use walkdir::WalkDir;

const SCOPES: [&str; 2] = ["20-日志/LifeOS", "00-系统/LifeOS/配置"];
const PENDING: &str = "pending.json";

/// Create one child under an already selected and canonical parent. Refuse a
/// redirected backup or conflict directory before any private data is staged.
pub(super) fn ensure_directory(path: &Path) -> Result<()> {
    let parent = path.parent().ok_or("找不到上级目录")?;
    if parent.canonicalize().map_err(err)? != parent {
        return Err("本地数据目录已变更".into());
    }
    match fs::create_dir(path) {
        Ok(()) => {}
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
        Err(e) => return Err(err(e)),
    }
    if !path.is_dir() || path.canonicalize().map_err(err)? != path {
        return Err(format!("无法确认本地数据目录 {}", path.display()));
    }
    Ok(())
}

fn checked(root: &Path, rel: &Path) -> Result<PathBuf> {
    if !SCOPES.iter().any(|scope| rel.starts_with(scope))
        || rel.components().any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("文件路径超出 LifeOS 管理范围".into());
    }
    let mut path = root.to_path_buf();
    for part in rel.components() {
        path.push(part);
        match path.symlink_metadata() {
            Ok(m) if m.is_symlink() => return Err(format!("不跟随符号链接：{}", path.display())),
            Ok(_) => {}
            Err(e) if e.kind() == ErrorKind::NotFound => break,
            Err(e) => return Err(err(e)),
        }
    }
    Ok(root.join(rel))
}

fn read(path: &Path) -> Result<Option<Source>> {
    match path.symlink_metadata() {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(err(e)),
        Ok(m) if !m.is_file() => return Err(format!("不是普通文件：{}", path.display())),
        _ => {}
    }
    let mut f = File::open(path).map_err(err)?;
    let modified = f.metadata().and_then(|m| m.modified()).map_err(err)?;
    let mut text = String::new();
    f.read_to_string(&mut text)
        .map_err(|e| format!("无法读取 {}：{e}", path.display()))?;
    if f.metadata().and_then(|m| m.modified()).map_err(err)? != modified {
        return Err(format!("{} 在读取期间被修改，请重试", path.display()));
    }
    Ok(Some(Source {
        hash: hash(&text),
        text,
        modified: modified.duration_since(UNIX_EPOCH).map_err(err)?.as_nanos(),
    }))
}

pub(super) fn scan(root: &Path) -> Result<Files> {
    if root
        .canonicalize()
        .map_err(|_| "资料库无法访问，请检查目录或磁盘")?
        != root
    {
        return Err("资料库位置已更改，请重新选择目录".into());
    }
    let mut paths = Vec::new();
    for scope in SCOPES {
        let dir = checked(root, Path::new(scope))?;
        if !dir.try_exists().map_err(err)? {
            continue;
        }
        for entry in WalkDir::new(dir)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| !e.file_name().to_string_lossy().starts_with('.'))
        {
            let entry = entry.map_err(err)?;
            if entry.file_type().is_symlink() {
                return Err(format!("不跟随符号链接：{}", entry.path().display()));
            }
            if !entry.file_type().is_file() || entry.path().extension().is_none_or(|s| s != "md") {
                continue;
            }
            paths.push(entry.into_path());
        }
    }
    // Read and hash the complete contents even when both mtime and size match.
    let sources = map_files(&paths, |path| read(path))?;
    let mut files = Files::new();
    for (path, source) in paths.iter().zip(sources) {
        if let Some(source) = source? {
            files.insert(path.strip_prefix(root).map_err(err)?.to_owned(), source);
        }
    }
    Ok(files)
}

fn stage(path: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let parent = path.parent().ok_or("路径缺少目录")?;
    fs::create_dir_all(parent).map_err(err)?;
    let mut file = NamedTempFile::new_in(parent).map_err(err)?;
    file.write_all(bytes).map_err(err)?;
    file.as_file().sync_all().map_err(err)?;
    Ok(file)
}

fn create(path: &Path, bytes: &[u8]) -> Result<()> {
    stage(path, bytes)?.persist_noclobber(path).map_err(err)?;
    Ok(())
}

// Even a local recovery file is untrusted. Only add visible Markdown under
// the normal managed scopes of a new, empty destination.
pub(super) fn recover_original(root: &Path, rel: &Path, text: &str) -> Result<()> {
    let path = checked(root, rel)?;
    if path.extension().is_none_or(|ext| ext != "md")
        || rel
            .iter()
            .any(|part| part.to_string_lossy().starts_with('.'))
    {
        return Err("快照中的原文路径无效".into());
    }
    create(&path, text.as_bytes())
}

pub(super) fn conflict(cache: &Path, records: &[Value], reason: &str) -> String {
    let result = (|| {
        let directory = cache.join("conflicts");
        ensure_directory(&directory)?;
        let mut file = tempfile::Builder::new()
            .prefix("LifeOS-")
            .suffix(".json")
            .tempfile_in(&directory)
            .map_err(err)?;
        {
            let mut out = std::io::BufWriter::new(&mut file);
            serde_json::to_writer_pretty(&mut out, records).map_err(err)?;
            out.flush().map_err(err)?;
        }
        file.as_file().sync_all().map_err(err)?;
        Ok::<_, String>(file.keep().map_err(err)?.1)
    })();
    match result {
        Ok(path) => format!(
            "CONFLICT:{reason}。本次操作的本地副本已存至 {}",
            path.display()
        ),
        Err(e) => format!("CONFLICT:{reason}。本地副本保存失败，请保留当前输入：{e}"),
    }
}

#[derive(Serialize, Deserialize)]
struct Journal {
    backup: String,
    entries: Vec<Entry>,
}

#[derive(Serialize, Deserialize)]
struct Entry {
    path: PathBuf,
    old: Option<String>,
    new: String,
}

impl Journal {
    fn backup_path(&self, cache: &Path, entry: &Entry) -> Result<PathBuf> {
        if !self.backup.starts_with("batch-") || self.backup.contains(['/', '\\']) {
            return Err("无效的恢复目录".into());
        }
        let directory = cache.join("backups").join(&self.backup);
        if directory.canonicalize().map_err(err)? != directory {
            return Err("备份目录路径已变更，已停止恢复".into());
        }
        checked(&directory, &entry.path)
    }
}

// Only undo a write if it still matches what this batch installed. Changes
// from an external editor are left in place and their backups retained.
pub(super) fn recover(root: &Path, cache: &Path) -> Result<()> {
    let marker = cache.join(PENDING);
    if !marker.try_exists().map_err(err)? {
        return Ok(());
    }
    let journal: Journal = serde_json::from_slice(&fs::read(&marker).map_err(err)?).map_err(err)?;
    let mut external = Vec::new();
    for entry in journal.entries.iter().rev() {
        let path = checked(root, &entry.path)?;
        let current = read(&path)?.map(|s| s.hash);
        if current == entry.old {
            continue;
        }
        if current.as_ref() != Some(&entry.new) {
            external.push(entry.path.display().to_string());
            continue;
        }
        if let Some(old) = &entry.old {
            let backup = fs::read(journal.backup_path(cache, entry)?).map_err(err)?;
            if &hash(&backup) != old {
                return Err(format!("备份校验失败，已停止恢复 {}", entry.path.display()));
            }
            let tmp = stage(&path, &backup)?;
            verify(&path, Some(&entry.new), None)?;
            tmp.persist(&path).map_err(err)?;
        } else {
            // Only the new, previously absent shard is removed during rollback.
            verify(&path, Some(&entry.new), None)?;
            fs::remove_file(path).map_err(err)?;
        }
    }
    fs::remove_file(marker).map_err(err)?;
    if !external.is_empty() {
        return Err(format!(
            "已保留外部修改，请核对 {}。备份目录 {}",
            external.join("、"),
            cache.join("backups").join(journal.backup).display()
        ));
    }
    Ok(())
}

fn verify(path: &Path, expected: Option<&String>, modified: Option<u128>) -> Result<()> {
    let actual = read(path)?;
    if actual.as_ref().map(|s| &s.hash) != expected
        || modified.is_some_and(|m| actual.as_ref().map(|s| s.modified) != Some(m))
    {
        return Err(format!("{} 已被外部修改", path.display()));
    }
    Ok(())
}

pub(super) fn commit(
    root: &Path,
    cache: &Path,
    files: &mut Files,
    writes: BTreeMap<PathBuf, String>,
) -> Result<()> {
    let backups = cache.join("backups");
    ensure_directory(&backups)?;
    let prefix = chrono::Utc::now()
        .format("batch-%Y%m%dT%H%M%S-")
        .to_string();
    let backup = tempfile::Builder::new()
        .prefix(&prefix)
        .tempdir_in(&backups)
        .map_err(err)?;
    let mut journal = Journal {
        backup: backup
            .path()
            .file_name()
            .ok_or("缺少备份目录")?
            .to_string_lossy()
            .into_owned(),
        entries: Vec::new(),
    };
    let mut stages = Vec::new();
    // Stage every write and back up every original before touching any facts.
    for (rel, content) in writes {
        let path = checked(root, &rel)?;
        let old = files.get(&rel);
        let entry = Entry {
            old: old.map(|s| s.hash.clone()),
            new: hash(&content),
            path: rel,
        };
        if let Some(old) = old {
            create(&journal.backup_path(cache, &entry)?, old.text.as_bytes())?;
        }
        stages.push(stage(&path, content.as_bytes())?);
        journal.entries.push(entry);
    }
    let marker = cache.join(PENDING);
    let manifest = serde_json::to_vec(&journal).map_err(err)?;
    create(&backup.path().join("manifest.json"), &manifest)?;
    let _ = backup.keep();
    create(&marker, &manifest)?;
    let result = (|| {
        for (entry, temp) in journal.entries.iter().zip(stages) {
            let path = checked(root, &entry.path)?;
            verify(
                &path,
                entry.old.as_ref(),
                files.get(&entry.path).map(|s| s.modified),
            )?;
            if entry.old.is_none() {
                temp.persist_noclobber(&path).map_err(err)?;
            } else {
                temp.persist(&path).map_err(err)?;
            }
            let updated = read(&path)?.ok_or("写入期间文件被移除")?;
            if updated.hash != entry.new {
                return Err("写入期间文件已被外部修改".to_string());
            }
            files.insert(entry.path.clone(), updated);
        }
        fs::remove_file(&marker).map_err(err)
    })();
    if let Err(e) = result {
        recover(root, cache).map_err(|recovery| format!("{e}。恢复提示：{recovery}"))?;
        return Err(e);
    }
    Ok(())
}
