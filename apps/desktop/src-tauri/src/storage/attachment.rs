use super::{connection::StorageConnection, StoreError};
use crate::{domain::Attachment, vault::VaultRoot};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use ulid::Ulid;

const ATTACHMENT_LIBRARY: &str = "lifeos-attachments";
const MAX_ATTACHMENT_BYTES: u64 = 100 * 1024 * 1024;
const ATTACHMENT_IMPORTS: &str = "lifeos-attachment-imports";

pub struct PreparedAttachment {
    pub metadata: Attachment,
    source: PathBuf,
}

pub struct InstalledAttachment {
    pub path: PathBuf,
}

pub struct AttachmentImportIntent {
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AttachmentImportJournal {
    contract_version: u32,
    attachment: Attachment,
    storage_kind: String,
    vault_path: Option<String>,
}

impl PreparedAttachment {
    pub fn from_source(source: &Path, project_id: &str, note_id: &str) -> Result<Self, StoreError> {
        Self::from_source_in(source, project_id, note_id, None)
    }

    pub fn from_health_source(
        source: &Path,
        project_id: &str,
        note_id: &str,
        date: &str,
        stage: &str,
        view: &str,
    ) -> Result<Self, StoreError> {
        if date.len() != 10
            || !date.chars().enumerate().all(|(index, value)| {
                matches!(index, 4 | 7) && value == '-'
                    || !matches!(index, 4 | 7) && value.is_ascii_digit()
            })
        {
            return Err(StoreError::Validation("健康照片日期格式无效".into()));
        }
        let safe_stage = safe_file_name(stage);
        let safe_view = safe_file_name(view);
        let prefix = format!("90-附件/LifeOS/健康进度照片/{date}/{safe_stage}/{safe_view}");
        Self::from_source_in(source, project_id, note_id, Some(&prefix))
    }

    fn from_source_in(
        source: &Path,
        project_id: &str,
        note_id: &str,
        relative_prefix: Option<&str>,
    ) -> Result<Self, StoreError> {
        if !source.is_absolute() {
            return Err(StoreError::Validation("附件源路径必须是绝对路径".into()));
        }
        let source_metadata = fs::symlink_metadata(source)
            .map_err(|error| StoreError::Io(format!("无法读取所选附件：{error}")))?;
        if source_metadata.file_type().is_symlink() || !source_metadata.is_file() {
            return Err(StoreError::Validation(
                "附件必须是普通文件，不能是符号链接".into(),
            ));
        }
        if source_metadata.len() > MAX_ATTACHMENT_BYTES {
            return Err(StoreError::Validation("单个附件不能超过 100 MB".into()));
        }
        let canonical = source
            .canonicalize()
            .map_err(|error| StoreError::Io(format!("无法解析所选附件：{error}")))?;
        let file_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| StoreError::Validation("附件文件名必须是有效文本".into()))?
            .trim()
            .to_owned();
        if file_name.chars().count() > 255 {
            return Err(StoreError::Validation("附件文件名不能超过 255 字".into()));
        }
        let id = format!("att_{}", Ulid::new());
        let stored_name = safe_file_name(&file_name);
        let relative_path = match relative_prefix {
            Some(prefix) => format!("{prefix}/{id}--{stored_name}"),
            None => format!("90-附件/LifeOS/项目附件/{project_id}/{id}--{stored_name}"),
        };
        let sha256 = hash_file(&canonical)?;
        Ok(Self {
            metadata: Attachment {
                id,
                project_id: project_id.into(),
                note_id: note_id.into(),
                file_name: file_name.clone(),
                media_type: media_type(&file_name),
                byte_size: source_metadata.len(),
                sha256,
                relative_path,
                created_at: chrono::Utc::now().to_rfc3339(),
            },
            source: canonical,
        })
    }

    pub fn install(
        &self,
        app_data_dir: &Path,
        connection: &StorageConnection,
    ) -> Result<InstalledAttachment, StoreError> {
        let target = attachment_path(app_data_dir, connection, &self.metadata.relative_path)?;
        if target.exists() {
            return Err(StoreError::Repository("附件目标 ID 冲突".into()));
        }
        let parent = target
            .parent()
            .ok_or_else(|| StoreError::Repository("附件目标缺少父目录".into()))?;
        let parent = parent.to_path_buf();
        fs::create_dir_all(&parent)
            .map_err(|error| StoreError::Io(format!("无法创建附件目录：{error}")))?;
        reject_symlink_ancestors(&parent, app_data_dir, connection)?;
        let temporary = parent.join(format!(".{}.importing", self.metadata.id));
        let result = (|| {
            let mut source = File::open(&self.source)
                .map_err(|error| StoreError::Io(format!("无法打开附件源文件：{error}")))?;
            let mut pending = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&temporary)
                .map_err(|error| StoreError::Io(format!("无法创建附件临时文件：{error}")))?;
            std::io::copy(&mut source, &mut pending)
                .map_err(|error| StoreError::Io(format!("无法复制附件：{error}")))?;
            pending
                .flush()
                .and_then(|_| pending.sync_all())
                .map_err(|error| StoreError::Io(format!("无法持久化附件：{error}")))?;
            if hash_file(&temporary)? != self.metadata.sha256 {
                return Err(StoreError::Repository("附件复制后 SHA-256 不一致".into()));
            }
            fs::rename(&temporary, &target)
                .map_err(|error| StoreError::Io(format!("无法提交附件文件：{error}")))?;
            File::open(&parent)
                .and_then(|directory| directory.sync_all())
                .map_err(|error| StoreError::Io(format!("无法同步附件目录：{error}")))?;
            Ok(InstalledAttachment { path: target })
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result
    }

    pub fn begin_intent(
        &self,
        app_data_dir: &Path,
        connection: &StorageConnection,
    ) -> Result<AttachmentImportIntent, StoreError> {
        let (storage_kind, vault_path) = match connection {
            StorageConnection::JsonActive => ("json", None),
            StorageConnection::VaultActive { vault_path, .. } => {
                ("vault", Some(vault_path.clone()))
            }
            state => return Err(StoreError::WriteLocked(Box::new(state.clone()))),
        };
        let directory = app_data_dir.join(ATTACHMENT_IMPORTS);
        fs::create_dir_all(&directory)
            .map_err(|error| StoreError::Io(format!("无法创建附件导入日志目录：{error}")))?;
        let path = directory.join(format!("{}.json", self.metadata.id));
        let bytes = serde_json::to_vec_pretty(&AttachmentImportJournal {
            contract_version: 1,
            attachment: self.metadata.clone(),
            storage_kind: storage_kind.into(),
            vault_path,
        })
        .map_err(|error| StoreError::Repository(error.to_string()))?;
        write_atomic(&path, &bytes, "附件导入日志")?;
        Ok(AttachmentImportIntent { path })
    }
}

impl InstalledAttachment {
    pub fn rollback(self, expected_sha256: &str) -> Result<(), StoreError> {
        if !self.path.exists() {
            return Ok(());
        }
        if hash_file(&self.path)? != expected_sha256 {
            return Err(StoreError::RecoveryRequired(
                "附件元数据写入失败，且已复制文件随后被修改；为避免数据丢失已保留文件".into(),
            ));
        }
        fs::remove_file(&self.path)
            .map_err(|error| StoreError::Io(format!("无法回滚附件文件：{error}")))
    }
}

impl AttachmentImportIntent {
    pub fn complete(self) -> Result<(), StoreError> {
        if self.path.exists() {
            fs::remove_file(&self.path)
                .map_err(|error| StoreError::Io(format!("无法清理附件导入日志：{error}")))?;
        }
        Ok(())
    }
}

pub fn json_attachment_root(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(ATTACHMENT_LIBRARY)
}

pub fn attachment_path(
    app_data_dir: &Path,
    connection: &StorageConnection,
    relative_path: &str,
) -> Result<PathBuf, StoreError> {
    match connection {
        StorageConnection::JsonActive => safe_library_target(app_data_dir, relative_path),
        StorageConnection::VaultActive { vault_path, .. } => {
            let root =
                VaultRoot::open(Path::new(vault_path)).map_err(StoreError::VaultUnavailable)?;
            root.safe_path(Path::new(relative_path))
                .map_err(StoreError::Repository)
        }
        state => Err(StoreError::WriteLocked(Box::new(state.clone()))),
    }
}

pub fn verify_attachments_at_root(
    root: &Path,
    attachments: &[Attachment],
) -> Result<(), StoreError> {
    for attachment in attachments {
        let relative = Path::new(&attachment.relative_path);
        if relative.is_absolute()
            || relative
                .components()
                .any(|item| !matches!(item, std::path::Component::Normal(_)))
        {
            return Err(StoreError::Validation("附件逻辑路径不安全".into()));
        }
        let path = root.join(relative);
        let metadata = fs::symlink_metadata(&path)
            .map_err(|_| StoreError::Repository(format!("附件 {} 缺失", attachment.id)))?;
        if metadata.file_type().is_symlink()
            || !metadata.is_file()
            || metadata.len() != attachment.byte_size
        {
            return Err(StoreError::Repository(format!(
                "附件 {} 的文件类型或大小不一致",
                attachment.id
            )));
        }
        if hash_file(&path)? != attachment.sha256 {
            return Err(StoreError::Repository(format!(
                "附件 {} 的 SHA-256 不一致",
                attachment.id
            )));
        }
    }
    Ok(())
}

pub fn recover_attachment_imports(
    app_data_dir: &Path,
    connection: &StorageConnection,
    attachments: &[Attachment],
) -> Result<(), StoreError> {
    let directory = app_data_dir.join(ATTACHMENT_IMPORTS);
    if !directory.exists() {
        return Ok(());
    }
    let mut paths = fs::read_dir(&directory)
        .map_err(|error| StoreError::Io(format!("无法读取附件导入日志：{error}")))?
        .map(|entry| entry.map(|value| value.path()))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| StoreError::Io(format!("无法读取附件导入日志项：{error}")))?;
    paths.sort();
    for path in paths {
        if path.extension().and_then(|value| value.to_str()) != Some("json") {
            continue;
        }
        let journal: AttachmentImportJournal = serde_json::from_slice(
            &fs::read(&path)
                .map_err(|error| StoreError::Io(format!("无法读取附件导入日志：{error}")))?,
        )
        .map_err(|error| StoreError::RecoveryRequired(format!("附件导入日志损坏：{error}")))?;
        validate_import_journal(&journal, connection)?;
        let target = attachment_path(app_data_dir, connection, &journal.attachment.relative_path)?;
        let committed = attachments
            .iter()
            .any(|attachment| attachment.id == journal.attachment.id);
        if committed {
            if !file_matches_attachment(&target, &journal.attachment)? {
                return Err(StoreError::RecoveryRequired(format!(
                    "已提交附件 {} 的文件缺失或被修改",
                    journal.attachment.id
                )));
            }
        } else if target.exists() {
            if !file_matches_attachment(&target, &journal.attachment)? {
                return Err(StoreError::RecoveryRequired(format!(
                    "未完成附件 {} 已被外部修改，已保留现场",
                    journal.attachment.id
                )));
            }
            fs::remove_file(&target)
                .map_err(|error| StoreError::Io(format!("无法清理未完成附件：{error}")))?;
        }
        fs::remove_file(&path)
            .map_err(|error| StoreError::Io(format!("无法清理附件导入日志：{error}")))?;
    }
    Ok(())
}

pub fn hash_file(path: &Path) -> Result<String, StoreError> {
    let mut file =
        File::open(path).map_err(|error| StoreError::Io(format!("无法读取附件：{error}")))?;
    let mut digest = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let count = file
            .read(&mut buffer)
            .map_err(|error| StoreError::Io(format!("无法计算附件哈希：{error}")))?;
        if count == 0 {
            break;
        }
        digest.update(&buffer[..count]);
    }
    Ok(format!("{:x}", digest.finalize()))
}

fn safe_library_target(app_data_dir: &Path, relative_path: &str) -> Result<PathBuf, StoreError> {
    let root = json_attachment_root(app_data_dir);
    fs::create_dir_all(&root)
        .map_err(|error| StoreError::Io(format!("无法创建本地附件库：{error}")))?;
    let canonical = root
        .canonicalize()
        .map_err(|error| StoreError::Io(format!("无法解析本地附件库：{error}")))?;
    let relative = Path::new(relative_path);
    if relative.is_absolute()
        || relative
            .components()
            .any(|item| !matches!(item, std::path::Component::Normal(_)))
    {
        return Err(StoreError::Validation("附件逻辑路径不安全".into()));
    }
    Ok(canonical.join(relative))
}

fn validate_import_journal(
    journal: &AttachmentImportJournal,
    connection: &StorageConnection,
) -> Result<(), StoreError> {
    let matches = match connection {
        StorageConnection::JsonActive => {
            journal.storage_kind == "json" && journal.vault_path.is_none()
        }
        StorageConnection::VaultActive { vault_path, .. } => {
            journal.storage_kind == "vault" && journal.vault_path.as_deref() == Some(vault_path)
        }
        _ => false,
    };
    if journal.contract_version != 1 || !matches {
        return Err(StoreError::RecoveryRequired(
            "附件导入日志与当前存储连接不一致".into(),
        ));
    }
    Ok(())
}

fn file_matches_attachment(path: &Path, attachment: &Attachment) -> Result<bool, StoreError> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(StoreError::Io(format!("无法检查附件文件：{error}"))),
    };
    Ok(!metadata.file_type().is_symlink()
        && metadata.is_file()
        && metadata.len() == attachment.byte_size
        && hash_file(path)? == attachment.sha256)
}

fn write_atomic(path: &Path, bytes: &[u8], label: &str) -> Result<(), StoreError> {
    if path.exists() {
        return Err(StoreError::RecoveryRequired(format!("{label}已存在")));
    }
    let parent = path
        .parent()
        .ok_or_else(|| StoreError::Repository(format!("{label}缺少父目录")))?;
    let temporary = parent.join(format!(".{}.tmp", Ulid::new()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temporary)
        .map_err(|error| StoreError::Io(format!("无法创建{label}：{error}")))?;
    file.write_all(bytes)
        .and_then(|_| file.flush())
        .and_then(|_| file.sync_all())
        .map_err(|error| StoreError::Io(format!("无法持久化{label}：{error}")))?;
    fs::rename(&temporary, path)
        .map_err(|error| StoreError::Io(format!("无法提交{label}：{error}")))?;
    Ok(())
}

fn reject_symlink_ancestors(
    parent: &Path,
    app_data_dir: &Path,
    connection: &StorageConnection,
) -> Result<(), StoreError> {
    let boundary =
        match connection {
            StorageConnection::JsonActive => json_attachment_root(app_data_dir)
                .canonicalize()
                .map_err(|error| StoreError::Io(error.to_string()))?,
            StorageConnection::VaultActive { vault_path, .. } => Path::new(vault_path)
                .canonicalize()
                .map_err(|error| StoreError::VaultUnavailable(error.to_string()))?,
            _ => return Ok(()),
        };
    let relative = parent
        .strip_prefix(&boundary)
        .map_err(|_| StoreError::Validation("附件目录越界".into()))?;
    let mut cursor = boundary;
    for component in relative.components() {
        cursor.push(component);
        if fs::symlink_metadata(&cursor)
            .map_err(|error| StoreError::Io(error.to_string()))?
            .file_type()
            .is_symlink()
        {
            return Err(StoreError::Validation("附件目录不能包含符号链接".into()));
        }
    }
    Ok(())
}

fn safe_file_name(value: &str) -> String {
    let mut safe = value
        .chars()
        .map(|character| {
            if character.is_control()
                || matches!(
                    character,
                    '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
                )
            {
                '_'
            } else {
                character
            }
        })
        .collect::<String>();
    if safe.chars().count() > 180 {
        safe = safe.chars().take(180).collect();
    }
    if safe.trim_matches([' ', '.', '_']).is_empty() {
        "attachment".into()
    } else {
        safe
    }
}

fn media_type(file_name: &str) -> Option<String> {
    let extension = Path::new(file_name)
        .extension()
        .and_then(|value| value.to_str())?
        .to_ascii_lowercase();
    let value = match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        "csv" => "text/csv",
        "json" => "application/json",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    };
    Some(value.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_verifies_and_rolls_back_json_attachment() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("研究资料.pdf");
        fs::write(&source, b"lifeos attachment").unwrap();
        let prepared = PreparedAttachment::from_source(&source, "prj_1", "note_1").unwrap();
        assert_eq!(prepared.metadata.byte_size, 17);
        assert_eq!(
            prepared.metadata.media_type.as_deref(),
            Some("application/pdf")
        );
        let installed = prepared
            .install(directory.path(), &StorageConnection::JsonActive)
            .unwrap();
        verify_attachments_at_root(
            &json_attachment_root(directory.path()),
            std::slice::from_ref(&prepared.metadata),
        )
        .unwrap();
        let path = installed.path.clone();
        installed.rollback(&prepared.metadata.sha256).unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn health_photo_uses_private_date_stage_and_view_path() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("正面照片.jpg");
        fs::write(&source, b"private photo").unwrap();
        let prepared = PreparedAttachment::from_health_source(
            &source,
            "prj_1",
            "note_1",
            "2026-08-05",
            "建立基线",
            "front",
        )
        .unwrap();
        assert!(prepared
            .metadata
            .relative_path
            .starts_with("90-附件/LifeOS/健康进度照片/2026-08-05/建立基线/front/"));
        assert_eq!(prepared.metadata.media_type.as_deref(), Some("image/jpeg"));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_source() {
        use std::os::unix::fs::symlink;
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("real.txt");
        let link = directory.path().join("link.txt");
        fs::write(&source, b"data").unwrap();
        symlink(&source, &link).unwrap();
        assert!(matches!(
            PreparedAttachment::from_source(&link, "prj_1", "note_1"),
            Err(StoreError::Validation(_))
        ));
    }

    #[test]
    fn recovers_interrupted_import_without_deleting_committed_attachment() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("crash.txt");
        fs::write(&source, b"crash safe").unwrap();
        let prepared = PreparedAttachment::from_source(&source, "prj_1", "note_1").unwrap();
        let _intent = prepared
            .begin_intent(directory.path(), &StorageConnection::JsonActive)
            .unwrap();
        let installed = prepared
            .install(directory.path(), &StorageConnection::JsonActive)
            .unwrap();
        recover_attachment_imports(directory.path(), &StorageConnection::JsonActive, &[]).unwrap();
        assert!(!installed.path.exists());

        let prepared = PreparedAttachment::from_source(&source, "prj_1", "note_1").unwrap();
        let _intent = prepared
            .begin_intent(directory.path(), &StorageConnection::JsonActive)
            .unwrap();
        let installed = prepared
            .install(directory.path(), &StorageConnection::JsonActive)
            .unwrap();
        recover_attachment_imports(
            directory.path(),
            &StorageConnection::JsonActive,
            std::slice::from_ref(&prepared.metadata),
        )
        .unwrap();
        assert!(installed.path.exists());
    }
}
