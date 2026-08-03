use crate::domain::{touch, WorkspaceSnapshot};
use std::{fs, io::Write, path::{Path, PathBuf}};

pub struct WorkspaceRepository { path: PathBuf }

impl WorkspaceRepository {
    pub fn new(base_dir: &Path) -> Self { Self { path: base_dir.join("lifeos").join("workspace-v1.json") } }

    pub fn load(&self) -> Result<WorkspaceSnapshot, String> {
        if !self.path.exists() { return Ok(WorkspaceSnapshot::default()); }
        let raw = fs::read_to_string(&self.path).map_err(|error| format!("无法读取工作区：{error}"))?;
        let snapshot: WorkspaceSnapshot = serde_json::from_str(&raw).map_err(|error| format!("工作区数据损坏，原文件已保留：{error}"))?;
        if snapshot.schema_version != 1 { return Err(format!("暂不支持工作区数据版本 {}", snapshot.schema_version)); }
        Ok(snapshot)
    }

    pub fn mutate<F>(&self, operation: F) -> Result<WorkspaceSnapshot, String> where F: FnOnce(&mut WorkspaceSnapshot) -> Result<(), String> {
        let mut snapshot = self.load()?;
        operation(&mut snapshot)?;
        touch(&mut snapshot);
        self.save(&snapshot)?;
        Ok(snapshot)
    }

    fn save(&self, snapshot: &WorkspaceSnapshot) -> Result<(), String> {
        let parent = self.path.parent().ok_or("工作区路径无效")?;
        fs::create_dir_all(parent).map_err(|error| format!("无法创建数据目录：{error}"))?;
        let temp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(snapshot).map_err(|error| format!("无法序列化工作区：{error}"))?;
        let mut file = fs::File::create(&temp).map_err(|error| format!("无法创建临时文件：{error}"))?;
        file.write_all(&bytes).and_then(|_| file.sync_all()).map_err(|error| format!("无法写入工作区：{error}"))?;
        fs::rename(&temp, &self.path).map_err(|error| format!("无法替换工作区文件：{error}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_and_restores_workspace() {
        let directory = tempfile::tempdir().unwrap();
        let repository = WorkspaceRepository::new(directory.path());
        let saved = repository.mutate(|workspace| { workspace.create_project("测试项目".into(), "".into())?; Ok(()) }).unwrap();
        let restored = repository.load().unwrap();
        assert_eq!(saved.revision, 1);
        assert_eq!(restored.projects[0].name, "测试项目");
    }
}
