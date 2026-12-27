// User input never supplies a directory or file path. Cover IDs are immutable,
// content-addressed names shared by all editions of the same published work.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{borrow::Borrow, collections::BTreeSet, io::Write};

const LIMIT: usize = 16 * 1024 * 1024;
const PREFIX: &str = "lifeos-cover:";

fn format(bytes: &[u8]) -> Result<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok(("png", "image/png"))
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Ok(("jpg", "image/jpeg"))
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Ok(("webp", "image/webp"))
    } else {
        Err("不支持此封面，请使用 PNG、JPG 或 WebP 图片".into())
    }
}
fn name(reference: &str) -> Result<&str> {
    let filename = reference.strip_prefix(PREFIX).unwrap_or_default();
    let (id, ext) = filename.split_once('.').unwrap_or_default();
    if !matches!(ext, "png" | "jpg" | "webp")
        || id.len() != 64
        || !id.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("无效的封面编号".into());
    }
    Ok(filename)
}
fn directory(root: &Path, backup: bool, create: bool) -> Result<PathBuf> {
    let parts: &[&str] = if backup {
        &["covers"]
    } else {
        &["00-系统", "LifeOS", "封面"]
    };
    let mut dir = root.to_owned();
    if dir.canonicalize().map_err(err)? != dir {
        return Err("资料库已移动，请重新打开".into());
    }
    for child in parts {
        dir.push(child);
        if create {
            store::ensure_directory(&dir)?;
        } else if dir
            .canonicalize()
            .map_err(|_| "未找到封面目录，请重新选择图片")?
            != dir
        {
            return Err("封面目录已被重定向".into());
        }
    }
    Ok(dir)
}
fn read(dir: &Path, reference: &str) -> Result<Vec<u8>> {
    let filename = name(reference)?;
    let path = dir.join(filename);
    let meta = path
        .symlink_metadata()
        .map_err(|_| "封面缺失，请重新选择图片或恢复备份")?;
    if !meta.is_file() || meta.len() > LIMIT as u64 {
        return Err("封面文件无效".into());
    }
    let bytes = fs::read(&path).map_err(err)?;
    let (ext, _) = format(&bytes)?;
    if filename != format!("{}.{ext}", hash(&bytes)) {
        return Err("封面内容已变化，请重新选择原图".into());
    }
    Ok(bytes)
}
fn write(dir: &Path, reference: &str, bytes: &[u8]) -> Result<()> {
    let path = dir.join(name(reference)?);
    let replace = match path.symlink_metadata() {
        Ok(m) if m.is_file() => {
            if read(dir, reference).is_ok() {
                return Ok(());
            }
            // A matching original was explicitly re-supplied. Preserve the
            // altered local file and repair only this managed immutable name.
            let mut retained = tempfile::Builder::new()
                .prefix("replaced-")
                .tempfile_in(dir)
                .map_err(err)?;
            std::io::copy(&mut File::open(&path).map_err(err)?, &mut retained).map_err(err)?;
            retained.as_file().sync_all().map_err(err)?;
            retained.keep().map_err(err)?;
            true
        }
        Ok(_) => return Err("封面路径不是普通文件".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(err(e)),
    };
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(err)?;
    file.write_all(bytes).map_err(err)?;
    file.as_file().sync_all().map_err(err)?;
    if replace {
        file.persist(path).map_err(err)?;
    } else {
        file.persist_noclobber(path).map_err(err)?;
    }
    Ok(())
}
fn references(value: &Value, found: &mut BTreeSet<String>) {
    match value {
        Value::Object(map) => {
            if let Some(s) = value["cover"].as_str().filter(|s| s.starts_with(PREFIX)) {
                found.insert(s.to_owned());
            }
            for child in map.values() {
                references(child, found)
            }
        }
        Value::Array(items) => {
            for item in items {
                references(item, found)
            }
        }
        _ => {}
    }
}
pub(super) fn ids<T: Borrow<Value>>(records: &[T]) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    for record in records {
        let row = record.borrow();
        if row["kind"] == "space" {
            references(&row["entries"], &mut found);
            references(&row["recoveries"], &mut found);
        }
    }
    found
}
pub(super) fn transfer(
    ids: &BTreeSet<String>,
    src: &Path,
    from_backup: bool,
    dst: &Path,
    to_backup: bool,
) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let origin = directory(src, from_backup, false)?;
    let target = directory(dst, to_backup, true)?;
    for id in ids {
        let bytes = read(&origin, id)?;
        write(&target, id, &bytes)?;
    }
    Ok(())
}
pub(super) fn verify(ids: &BTreeSet<String>, root: &Path, backup: bool) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let dir = directory(root, backup, false)?;
    for id in ids {
        read(&dir, id)?;
    }
    Ok(())
}
impl Vault {
    pub fn save_cover(&self, data: &str) -> Result<String> {
        let (header, body) = data.split_once(',').ok_or("图片为空")?;
        if body.len() > LIMIT.div_ceil(3) * 4 {
            return Err("单张封面不能超过 16 MB".into());
        }
        let bytes = STANDARD.decode(body).map_err(|_| "无法读取封面")?;
        let (ext, mime) = format(&bytes)?;
        if header != format!("data:{mime};base64") || bytes.len() > LIMIT {
            return Err("请检查封面格式或大小".into());
        }
        let reference = format!("{PREFIX}{}.{ext}", hash(&bytes));
        let _guard = self.lock()?;
        write(&directory(&self.root, false, true)?, &reference, &bytes)?;
        Ok(reference)
    }
    pub fn read_cover(&self, reference: &str) -> Result<String> {
        let bytes = read(&directory(&self.root, false, false)?, reference)?;
        let (_, mime) = format(&bytes)?;
        Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
    }
}
