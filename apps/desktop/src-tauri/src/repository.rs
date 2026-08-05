use crate::domain::{touch, WorkspaceSnapshot};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use ulid::Ulid;

const BACKUP_COUNT: usize = 3;
const STALE_LOCK_AFTER: Duration = Duration::from_secs(5 * 60);

#[derive(Debug, Clone)]
pub struct VersionedWorkspace {
    pub snapshot: WorkspaceSnapshot,
    pub generation_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VersionedRepositoryError {
    RevisionConflict { expected: u64, actual: u64 },
    GenerationConflict { expected: String, actual: String },
    RestoreConfirmationRequired,
    Operation(String),
    Validation(String),
}

pub struct WorkspaceRepository {
    path: PathBuf,
}

struct RepositoryLock {
    path: PathBuf,
}

impl Drop for RepositoryLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

impl WorkspaceRepository {
    pub fn new(base_dir: &Path) -> Self {
        Self {
            path: base_dir.join("lifeos").join("workspace-v1.json"),
        }
    }

    /// Canonical source artifact used by the one-way JSON -> Vault migration.
    /// Migration callers must treat this path as read-only.
    pub(crate) fn source_path(&self) -> &Path {
        &self.path
    }

    /// Captures the exact migration source under the repository lock. Preview
    /// uses an in-memory default for a fresh workspace; apply materializes that
    /// exact default so crash recovery and later proof checks see stable bytes.
    pub(crate) fn migration_source_bytes(
        &self,
        materialize_fresh_source: bool,
    ) -> Result<Vec<u8>, VersionedRepositoryError> {
        // Preview callers hold the connection lock, which excludes every
        // supported JSON writer. Avoid creating the repository directory just
        // to lock a source that does not exist yet.
        if !materialize_fresh_source && !self.path.exists() {
            return Self::default_migration_source_bytes();
        }
        let _lock = self
            .acquire_lock()
            .map_err(VersionedRepositoryError::Operation)?;
        if self.path.exists() {
            let bytes = fs::read(&self.path).map_err(|error| {
                VersionedRepositoryError::Operation(format!("无法读取工作区：{error}"))
            })?;
            Self::parse_snapshot_bytes(&bytes).map_err(VersionedRepositoryError::Operation)?;
            return Ok(bytes);
        }

        let bytes = Self::default_migration_source_bytes()?;
        let snapshot: WorkspaceSnapshot = serde_json::from_slice(&bytes).map_err(|error| {
            VersionedRepositoryError::Operation(format!("无法解析默认工作区：{error}"))
        })?;
        if materialize_fresh_source {
            self.write_atomic(&snapshot)
                .map_err(VersionedRepositoryError::Operation)?;
            return fs::read(&self.path).map_err(|error| {
                VersionedRepositoryError::Operation(format!("无法读取工作区：{error}"))
            });
        }
        Ok(bytes)
    }

    fn default_migration_source_bytes() -> Result<Vec<u8>, VersionedRepositoryError> {
        let snapshot = WorkspaceSnapshot::default();
        snapshot
            .validate()
            .map_err(VersionedRepositoryError::Validation)?;
        serde_json::to_vec_pretty(&snapshot).map_err(|error| {
            VersionedRepositoryError::Operation(format!("无法序列化默认工作区：{error}"))
        })
    }

    pub fn load(&self) -> Result<WorkspaceSnapshot, String> {
        if !self.path.exists() {
            return Ok(WorkspaceSnapshot::default());
        }
        self.read_snapshot(&self.path)
    }

    pub fn load_versioned(&self) -> Result<VersionedWorkspace, VersionedRepositoryError> {
        let _lock = self
            .acquire_lock()
            .map_err(VersionedRepositoryError::Operation)?;
        if !self.path.exists() {
            let snapshot = WorkspaceSnapshot::default();
            snapshot
                .validate()
                .map_err(VersionedRepositoryError::Validation)?;
            self.write_atomic(&snapshot)
                .map_err(VersionedRepositoryError::Operation)?;
        }
        self.read_current_versioned_unlocked()
            .map_err(VersionedRepositoryError::Operation)
    }

    pub fn mutate_versioned<F>(
        &self,
        expected_revision: u64,
        expected_generation: &str,
        operation: F,
    ) -> Result<VersionedWorkspace, VersionedRepositoryError>
    where
        F: FnOnce(&mut WorkspaceSnapshot) -> Result<(), String>,
    {
        let _lock = self
            .acquire_lock()
            .map_err(VersionedRepositoryError::Operation)?;
        let mut current = self
            .read_current_versioned_unlocked()
            .map_err(VersionedRepositoryError::Operation)?;
        validate_versioned_expectation(&current, expected_revision, expected_generation)?;
        operation(&mut current.snapshot).map_err(VersionedRepositoryError::Validation)?;
        touch(&mut current.snapshot);
        current
            .snapshot
            .validate()
            .map_err(VersionedRepositoryError::Validation)?;
        self.save(&current.snapshot)
            .map_err(VersionedRepositoryError::Operation)?;
        self.read_current_versioned_unlocked()
            .map_err(VersionedRepositoryError::Operation)
    }

    pub fn restore_latest_backup_versioned(
        &self,
        expected: Option<(u64, &str)>,
    ) -> Result<VersionedWorkspace, VersionedRepositoryError> {
        let _lock = self
            .acquire_lock()
            .map_err(VersionedRepositoryError::Operation)?;
        let current = self.read_current_versioned_unlocked();
        let current_revision = match (&current, expected) {
            (Ok(current), Some((revision, generation))) => {
                validate_versioned_expectation(current, revision, generation)?;
                current.snapshot.revision
            }
            (Ok(_), None) => {
                return Err(VersionedRepositoryError::RestoreConfirmationRequired);
            }
            (Err(error), Some(_)) => {
                return Err(VersionedRepositoryError::Operation(error.clone()));
            }
            (Err(_), None) => self.read_revision_without_validation().unwrap_or(0),
        };
        let mut errors = Vec::new();
        for slot in 1..=BACKUP_COUNT {
            let backup = self.backup_path(slot);
            if !backup.exists() {
                continue;
            }
            match self.read_snapshot(&backup) {
                Ok(mut snapshot) => {
                    snapshot.revision = current_revision.max(snapshot.revision) + 1;
                    snapshot.updated_at = chrono::Utc::now().to_rfc3339();
                    snapshot
                        .validate()
                        .map_err(VersionedRepositoryError::Validation)?;
                    self.preserve_current_before_restore()
                        .map_err(VersionedRepositoryError::Operation)?;
                    self.write_atomic(&snapshot)
                        .map_err(VersionedRepositoryError::Operation)?;
                    return self
                        .read_current_versioned_unlocked()
                        .map_err(VersionedRepositoryError::Operation);
                }
                Err(error) => errors.push(format!("{}：{error}", backup.display())),
            }
        }
        Err(VersionedRepositoryError::Operation(if errors.is_empty() {
            "没有可恢复的工作区备份".into()
        } else {
            format!("没有有效的工作区备份：{}", errors.join("；"))
        }))
    }

    /// Best-effort recovery capability probe. It coordinates with repository
    /// writers but never rotates, creates, replaces, or deletes workspace data.
    pub(crate) fn has_valid_backup(&self) -> bool {
        if self.path.parent().is_none_or(|parent| !parent.exists()) {
            return false;
        }
        let Ok(_lock) = self.acquire_lock() else {
            return false;
        };
        self.has_valid_backup_unlocked()
    }

    /// Token-less restore is a narrow break-glass path. The current document
    /// and backup capability are checked while holding the same repository
    /// lock used by restore, so a recovered/current writer closes this path.
    pub(crate) fn can_restore_unreadable_current(&self) -> bool {
        if self.path.parent().is_none_or(|parent| !parent.exists()) {
            return false;
        }
        let Ok(_lock) = self.acquire_lock() else {
            return false;
        };
        self.read_current_versioned_unlocked().is_err() && self.has_valid_backup_unlocked()
    }

    fn has_valid_backup_unlocked(&self) -> bool {
        (1..=BACKUP_COUNT).any(|slot| {
            let backup = self.backup_path(slot);
            backup.exists() && self.read_snapshot(&backup).is_ok()
        })
    }

    pub fn mutate<F>(
        &self,
        expected_revision: u64,
        operation: F,
    ) -> Result<WorkspaceSnapshot, String>
    where
        F: FnOnce(&mut WorkspaceSnapshot) -> Result<(), String>,
    {
        let _lock = self.acquire_lock()?;
        let mut snapshot = self.load()?;
        if snapshot.revision != expected_revision {
            return Err(format!(
                "工作区已被其他窗口更新，请重新加载后再试（期望 revision {expected_revision}，当前 revision {}）",
                snapshot.revision
            ));
        }
        operation(&mut snapshot)?;
        touch(&mut snapshot);
        snapshot.validate()?;
        self.save(&snapshot)?;
        Ok(snapshot)
    }

    pub fn restore_latest_backup(
        &self,
        expected_revision: Option<u64>,
    ) -> Result<WorkspaceSnapshot, String> {
        let _lock = self.acquire_lock()?;
        let current_revision = self.read_revision_without_validation().unwrap_or(0);
        if expected_revision.is_some_and(|expected| expected != current_revision) {
            return Err(format!(
                "工作区已被其他窗口更新，请重新加载后再试（期望 revision {}，当前 revision {current_revision}）",
                expected_revision.unwrap_or_default()
            ));
        }
        let mut errors = Vec::new();

        for slot in 1..=BACKUP_COUNT {
            let backup = self.backup_path(slot);
            if !backup.exists() {
                continue;
            }
            match self.read_snapshot(&backup) {
                Ok(mut snapshot) => {
                    snapshot.revision = current_revision.max(snapshot.revision) + 1;
                    snapshot.updated_at = chrono::Utc::now().to_rfc3339();
                    snapshot.validate()?;
                    self.preserve_current_before_restore()?;
                    self.write_atomic(&snapshot)?;
                    return Ok(snapshot);
                }
                Err(error) => errors.push(format!("{}：{error}", backup.display())),
            }
        }

        if errors.is_empty() {
            Err("没有可恢复的工作区备份".into())
        } else {
            Err(format!("没有有效的工作区备份：{}", errors.join("；")))
        }
    }

    fn read_snapshot(&self, path: &Path) -> Result<WorkspaceSnapshot, String> {
        let raw = fs::read(path).map_err(|error| format!("无法读取工作区：{error}"))?;
        Self::parse_snapshot_bytes(&raw)
    }

    fn read_current_versioned_unlocked(&self) -> Result<VersionedWorkspace, String> {
        if !self.path.exists() {
            return Ok(VersionedWorkspace {
                snapshot: WorkspaceSnapshot::default(),
                generation_sha256: "json:0".into(),
            });
        }
        let raw = fs::read(&self.path).map_err(|error| format!("无法读取工作区：{error}"))?;
        let snapshot = Self::parse_snapshot_bytes(&raw)?;
        Ok(VersionedWorkspace {
            snapshot,
            generation_sha256: format!("json-sha256:{:x}", Sha256::digest(&raw)),
        })
    }

    fn parse_snapshot_bytes(raw: &[u8]) -> Result<WorkspaceSnapshot, String> {
        let snapshot: WorkspaceSnapshot = serde_json::from_slice(raw)
            .map_err(|error| format!("工作区数据损坏，原文件已保留：{error}"))?;
        if snapshot.schema_version != 1 {
            return Err(format!(
                "暂不支持工作区数据版本 {}",
                snapshot.schema_version
            ));
        }
        snapshot.validate()?;
        Ok(snapshot)
    }

    fn read_revision_without_validation(&self) -> Option<u64> {
        let raw = fs::read_to_string(&self.path).ok()?;
        let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
        value.get("revision")?.as_u64()
    }

    fn acquire_lock(&self) -> Result<RepositoryLock, String> {
        let parent = self.path.parent().ok_or("工作区路径无效")?;
        fs::create_dir_all(parent).map_err(|error| format!("无法创建数据目录：{error}"))?;
        let path = parent.join("workspace-v1.lock");
        for attempt in 0..2 {
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(mut file) => {
                    writeln!(file, "{}", std::process::id())
                        .and_then(|_| file.sync_all())
                        .map_err(|error| format!("无法写入工作区锁：{error}"))?;
                    return Ok(RepositoryLock { path });
                }
                Err(error)
                    if error.kind() == io::ErrorKind::AlreadyExists
                        && attempt == 0
                        && Self::lock_is_stale(&path) =>
                {
                    fs::remove_file(&path)
                        .map_err(|error| format!("无法清理已失效的工作区锁：{error}"))?;
                }
                Err(error) => {
                    return Err(format!(
                        "工作区正在被另一个窗口写入，请稍后重试（锁定失败：{error}）"
                    ));
                }
            }
        }
        Err("工作区正在被另一个窗口写入，请稍后重试".into())
    }

    fn lock_is_stale(path: &Path) -> bool {
        let age_expired = fs::metadata(path)
            .and_then(|metadata| metadata.modified())
            .ok()
            .and_then(|modified| SystemTime::now().duration_since(modified).ok())
            .is_some_and(|age| age >= STALE_LOCK_AFTER);
        let pid = fs::read_to_string(path)
            .ok()
            .and_then(|raw| raw.trim().parse::<u32>().ok());

        match pid {
            Some(pid) => !process_is_alive(pid),
            None => age_expired,
        }
    }

    fn save(&self, snapshot: &WorkspaceSnapshot) -> Result<(), String> {
        self.rotate_backups()?;
        self.write_atomic(snapshot)
    }

    fn preserve_current_before_restore(&self) -> Result<(), String> {
        if !self.path.exists() {
            return Ok(());
        }
        let parent = self.path.parent().ok_or("工作区路径无效")?;
        let preserved = parent.join(format!("workspace-v1.pre-restore.{}.json", Ulid::new()));
        fs::copy(&self.path, &preserved)
            .and_then(|_| OpenOptions::new().read(true).open(&preserved))
            .and_then(|file| file.sync_all())
            .map_err(|error| format!("无法在恢复前保留当前工作区：{error}"))?;
        Ok(())
    }

    fn rotate_backups(&self) -> Result<(), String> {
        if self.backup_path(BACKUP_COUNT).exists() {
            fs::remove_file(self.backup_path(BACKUP_COUNT))
                .map_err(|error| format!("无法轮换最旧备份：{error}"))?;
        }
        for slot in (1..BACKUP_COUNT).rev() {
            let source = self.backup_path(slot);
            if source.exists() {
                fs::rename(&source, self.backup_path(slot + 1))
                    .map_err(|error| format!("无法轮换工作区备份：{error}"))?;
            }
        }
        if self.path.exists() {
            fs::copy(&self.path, self.backup_path(1))
                .and_then(|_| OpenOptions::new().read(true).open(self.backup_path(1)))
                .and_then(|file| file.sync_all())
                .map_err(|error| format!("无法创建工作区备份：{error}"))?;
        }
        Ok(())
    }

    fn write_atomic(&self, snapshot: &WorkspaceSnapshot) -> Result<(), String> {
        let parent = self.path.parent().ok_or("工作区路径无效")?;
        fs::create_dir_all(parent).map_err(|error| format!("无法创建数据目录：{error}"))?;
        let temp = parent.join(format!("workspace-v1.{}.tmp", Ulid::new()));
        let bytes = serde_json::to_vec_pretty(snapshot)
            .map_err(|error| format!("无法序列化工作区：{error}"))?;

        let result = (|| {
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)
                .map_err(|error| format!("无法创建临时文件：{error}"))?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|error| format!("无法写入工作区：{error}"))?;
            fs::rename(&temp, &self.path)
                .map_err(|error| format!("无法替换工作区文件：{error}"))?;
            OpenOptions::new()
                .read(true)
                .open(parent)
                .and_then(|directory| directory.sync_all())
                .map_err(|error| format!("无法同步工作区目录：{error}"))?;
            Ok(())
        })();

        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result
    }

    fn backup_path(&self, slot: usize) -> PathBuf {
        self.path.with_extension(format!("json.backup.{slot}"))
    }
}

fn validate_versioned_expectation(
    current: &VersionedWorkspace,
    expected_revision: u64,
    expected_generation: &str,
) -> Result<(), VersionedRepositoryError> {
    if current.snapshot.revision != expected_revision {
        return Err(VersionedRepositoryError::RevisionConflict {
            expected: expected_revision,
            actual: current.snapshot.revision,
        });
    }
    if current.generation_sha256 != expected_generation {
        return Err(VersionedRepositoryError::GenerationConflict {
            expected: expected_generation.into(),
            actual: current.generation_sha256.clone(),
        });
    }
    Ok(())
}

#[cfg(unix)]
fn process_is_alive(pid: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else {
        return false;
    };
    // Signal 0 does not deliver a signal; it only checks whether the process exists.
    let result = unsafe { libc::kill(pid, 0) };
    result == 0 || io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(not(unix))]
fn process_is_alive(_pid: u32) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn persists_and_restores_workspace() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let saved = repository
            .mutate(0, |workspace| {
                workspace.create_project("测试项目".into(), "".into())?;
                Ok(())
            })
            .unwrap();
        let restored = repository.load().unwrap();
        assert_eq!(saved.revision, 1);
        assert_eq!(restored.projects[0].name, "测试项目");
    }

    #[test]
    fn rejects_stale_revision_without_overwriting_data() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        repository
            .mutate(0, |workspace| {
                workspace.create_project("第一个项目".into(), "".into())?;
                Ok(())
            })
            .unwrap();

        let error = repository
            .mutate(0, |workspace| {
                workspace.create_project("陈旧写入".into(), "".into())?;
                Ok(())
            })
            .unwrap_err();

        assert!(error.contains("其他窗口更新"));
        let current = repository.load().unwrap();
        assert_eq!(current.revision, 1);
        assert_eq!(current.projects.len(), 1);
        assert_eq!(current.projects[0].name, "第一个项目");
    }

    #[test]
    fn versioned_load_snapshot_and_generation_come_from_same_bytes() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let initial = repository.load_versioned().unwrap();
        repository
            .mutate_versioned(
                initial.snapshot.revision,
                &initial.generation_sha256,
                |workspace| {
                    workspace.create_project("一致性项目".into(), String::new())?;
                    Ok(())
                },
            )
            .unwrap();

        let loaded = repository.load_versioned().unwrap();
        let raw = fs::read(&repository.path).unwrap();
        let parsed: WorkspaceSnapshot = serde_json::from_slice(&raw).unwrap();
        assert_eq!(loaded.snapshot.revision, parsed.revision);
        assert_eq!(loaded.snapshot.projects[0].name, parsed.projects[0].name);
        assert_eq!(
            loaded.generation_sha256,
            format!("json-sha256:{:x}", Sha256::digest(raw))
        );
    }

    #[test]
    fn first_versioned_load_materializes_stable_default_entity_ids() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let initial = repository.load_versioned().unwrap();
        let habit_id = initial.snapshot.habits[0].id.clone();
        assert!(repository.path.exists());
        let saved = repository
            .mutate_versioned(
                initial.snapshot.revision,
                &initial.generation_sha256,
                |workspace| {
                    workspace.record_habit_log(
                        &habit_id,
                        workspace.habits[0].start_date.clone(),
                        "completed".into(),
                        None,
                    )?;
                    Ok(())
                },
            )
            .unwrap();
        assert_eq!(saved.snapshot.habit_logs[0].habit_id, habit_id);
    }

    #[test]
    fn versioned_mutation_rejects_same_revision_different_bytes_before_operation() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let initial = repository.load_versioned().unwrap();
        let saved = repository
            .mutate_versioned(
                initial.snapshot.revision,
                &initial.generation_sha256,
                |_| Ok(()),
            )
            .unwrap();
        let value: serde_json::Value =
            serde_json::from_slice(&fs::read(&repository.path).unwrap()).unwrap();
        fs::write(&repository.path, serde_json::to_vec(&value).unwrap()).unwrap();
        let operation_called = Cell::new(false);
        let error = repository
            .mutate_versioned(saved.snapshot.revision, &saved.generation_sha256, |_| {
                operation_called.set(true);
                Ok(())
            })
            .unwrap_err();
        assert!(matches!(
            error,
            VersionedRepositoryError::GenerationConflict { .. }
        ));
        assert!(!operation_called.get());
        assert_eq!(repository.load().unwrap().revision, saved.snapshot.revision);
    }

    #[test]
    fn versioned_mutation_classifies_domain_errors_as_validation() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let initial = repository.load_versioned().unwrap();
        let error = repository
            .mutate_versioned(
                initial.snapshot.revision,
                &initial.generation_sha256,
                |workspace| {
                    workspace.create_project(String::new(), String::new())?;
                    Ok(())
                },
            )
            .unwrap_err();

        assert_eq!(
            error,
            VersionedRepositoryError::Validation("项目名称不能为空".into())
        );
    }

    #[test]
    fn valid_backup_probe_is_read_only_and_ignores_corrupt_backups() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        repository.mutate(0, |_| Ok(())).unwrap();
        assert!(!repository.has_valid_backup());
        repository.mutate(1, |_| Ok(())).unwrap();
        assert!(repository.has_valid_backup());

        let current_before = fs::read(&repository.path).unwrap();
        fs::write(repository.backup_path(1), b"invalid json").unwrap();
        assert!(!repository.has_valid_backup());
        assert_eq!(fs::read(&repository.path).unwrap(), current_before);
    }

    #[test]
    fn load_rejects_structurally_invalid_workspace() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        repository
            .mutate(0, |workspace| {
                workspace.create_project("项目".into(), "".into())?;
                Ok(())
            })
            .unwrap();
        let mut value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&repository.path).unwrap()).unwrap();
        value["projects"][0]["status"] = serde_json::Value::String("invalid".into());
        fs::write(&repository.path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();

        let error = repository.load().unwrap_err();
        assert!(error.contains("项目状态无效"));
    }

    #[test]
    fn keeps_three_rotating_backups_and_restores_latest_valid_one() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        for revision in 0..4 {
            repository
                .mutate(revision, |workspace| {
                    workspace.create_project(format!("项目 {revision}"), "".into())?;
                    Ok(())
                })
                .unwrap();
        }

        for slot in 1..=BACKUP_COUNT {
            assert!(repository.backup_path(slot).exists());
        }
        fs::write(repository.backup_path(1), b"invalid json").unwrap();
        let restored = repository.restore_latest_backup(Some(4)).unwrap();
        assert_eq!(restored.revision, 5);
        assert_eq!(restored.projects.len(), 2);
        assert_eq!(repository.load().unwrap().projects.len(), 2);
        let preserved = fs::read_dir(repository.path.parent().unwrap())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("workspace-v1.pre-restore.")
            })
            .count();
        assert_eq!(preserved, 1);
    }

    #[test]
    fn rejects_restore_when_confirmation_revision_is_stale() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        repository.mutate(0, |_| Ok(())).unwrap();
        repository.mutate(1, |_| Ok(())).unwrap();

        let error = repository.restore_latest_backup(Some(1)).unwrap_err();
        assert!(error.contains("其他窗口更新"));
        assert_eq!(repository.load().unwrap().revision, 2);
    }

    #[test]
    fn uses_unique_temp_files_and_leaves_none_after_success() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        repository.mutate(0, |_| Ok(())).unwrap();
        repository.mutate(1, |_| Ok(())).unwrap();

        let parent = repository.path.parent().unwrap();
        let temp_files = fs::read_dir(parent)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.path().extension().is_some_and(|value| value == "tmp"))
            .count();
        assert_eq!(temp_files, 0);
    }

    #[test]
    fn backup_rotation_failure_preserves_current_workspace_bytes() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        for revision in 0..4 {
            repository
                .mutate(revision, |workspace| {
                    workspace.create_project(format!("稳定项目 {revision}"), String::new())?;
                    Ok(())
                })
                .unwrap();
        }
        let current_before = fs::read(&repository.path).unwrap();
        let oldest_backup = repository.backup_path(BACKUP_COUNT);
        fs::remove_file(&oldest_backup).unwrap();
        fs::create_dir(&oldest_backup).unwrap();

        let error = repository
            .mutate(4, |workspace| {
                workspace.create_project("不得写入".into(), String::new())?;
                Ok(())
            })
            .unwrap_err();

        assert!(error.contains("无法轮换最旧备份"));
        assert_eq!(fs::read(&repository.path).unwrap(), current_before);
        assert_eq!(repository.load().unwrap().revision, 4);
        assert!(!repository
            .load()
            .unwrap()
            .projects
            .iter()
            .any(|project| project.name == "不得写入"));
    }

    #[cfg(unix)]
    #[test]
    fn recovers_lock_left_by_terminated_process() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let parent = repository.path.parent().unwrap();
        fs::create_dir_all(parent).unwrap();
        fs::write(parent.join("workspace-v1.lock"), "2147483647\n").unwrap();

        let snapshot = repository.mutate(0, |_| Ok(())).unwrap();
        assert_eq!(snapshot.revision, 1);
        assert!(!parent.join("workspace-v1.lock").exists());
    }
}
