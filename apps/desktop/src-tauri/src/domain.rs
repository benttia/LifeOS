use chrono::Utc;
use serde::{Deserialize, Serialize};
use ulid::Ulid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub revision: u64,
    pub projects: Vec<Project>,
    pub notes: Vec<Note>,
    pub goals: Vec<Goal>,
    pub actions: Vec<Action>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project { pub id: String, pub workspace_id: String, pub name: String, pub description: String, pub status: String, pub created_at: String, pub updated_at: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note { pub id: String, pub project_id: String, pub parent_id: Option<String>, pub kind: String, pub title: String, pub content: String, pub sort_order: usize, pub created_at: String, pub updated_at: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal { pub id: String, pub project_id: String, pub title: String, pub r#type: String, pub status: String, pub current_value: Option<f64>, pub target_value: Option<f64>, pub unit: Option<String>, pub deadline: Option<String>, pub created_at: String, pub updated_at: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action { pub id: String, pub project_id: String, pub goal_id: Option<String>, pub title: String, pub status: String, pub priority: String, pub planned_date: Option<String>, pub completed_at: Option<String>, pub created_at: String, pub updated_at: String }

impl Default for WorkspaceSnapshot {
    fn default() -> Self {
        let stamp = now();
        Self { schema_version: 1, id: new_id("ws"), name: "我的 LifeOS".into(), revision: 0, projects: vec![], notes: vec![], goals: vec![], actions: vec![], created_at: stamp.clone(), updated_at: stamp }
    }
}

impl WorkspaceSnapshot {
    pub fn create_project(&mut self, name: String, description: String) -> Result<String, String> {
        let name = required(name, "项目名称", 80)?;
        if description.chars().count() > 500 { return Err("项目说明不能超过 500 字".into()); }
        let stamp = now(); let id = new_id("prj");
        self.projects.push(Project { id: id.clone(), workspace_id: self.id.clone(), name, description: description.trim().into(), status: "active".into(), created_at: stamp.clone(), updated_at: stamp });
        Ok(id)
    }

    pub fn create_note(&mut self, project_id: String, parent_id: Option<String>, kind: String, title: String) -> Result<String, String> {
        self.require_project(&project_id)?;
        if kind != "folder" && kind != "document" { return Err("笔记类型无效".into()); }
        if let Some(parent) = &parent_id {
            let parent_note = self.notes.iter().find(|note| &note.id == parent).ok_or("父级笔记不存在")?;
            if parent_note.project_id != project_id { return Err("不能跨项目建立笔记层级".into()); }
            if parent_note.kind != "folder" { return Err("父级必须是文件夹".into()); }
            if self.note_depth(parent) >= 8 { return Err("笔记最多支持 8 层".into()); }
        }
        let title = required(title, "笔记标题", 120)?;
        let sort_order = self.notes.iter().filter(|note| note.project_id == project_id && note.parent_id == parent_id).count();
        let stamp = now(); let id = new_id("note");
        self.notes.push(Note { id: id.clone(), project_id, parent_id, kind, title, content: String::new(), sort_order, created_at: stamp.clone(), updated_at: stamp });
        Ok(id)
    }

    pub fn update_note(&mut self, note_id: &str, title: String, content: String) -> Result<(), String> {
        let title = required(title, "笔记标题", 120)?;
        let note = self.notes.iter_mut().find(|note| note.id == note_id).ok_or("笔记不存在")?;
        if note.kind == "folder" && !content.trim().is_empty() { return Err("文件夹不能保存正文".into()); }
        note.title = title; note.content = if note.kind == "document" { content } else { String::new() }; note.updated_at = now();
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_goal(&mut self, project_id: String, title: String, goal_type: String, current_value: Option<f64>, target_value: Option<f64>, unit: Option<String>, deadline: Option<String>) -> Result<String, String> {
        self.require_project(&project_id)?;
        if goal_type != "numeric" && goal_type != "staged" { return Err("目标类型无效".into()); }
        if goal_type == "numeric" && target_value.is_none_or(|value| !value.is_finite() || value <= 0.0) { return Err("数值目标需要大于 0 的目标值".into()); }
        let title = required(title, "目标名称", 120)?; let stamp = now(); let id = new_id("goal");
        self.goals.push(Goal { id: id.clone(), project_id, title, r#type: goal_type, status: "active".into(), current_value, target_value, unit: clean_optional(unit, 20)?, deadline, created_at: stamp.clone(), updated_at: stamp });
        Ok(id)
    }

    pub fn create_action(&mut self, project_id: String, goal_id: Option<String>, title: String) -> Result<String, String> {
        self.require_project(&project_id)?;
        if let Some(goal_id) = &goal_id {
            let goal = self.goals.iter().find(|goal| &goal.id == goal_id).ok_or("目标不存在")?;
            if goal.project_id != project_id { return Err("目标不属于当前项目".into()); }
        }
        let title = required(title, "行动名称", 120)?; let stamp = now(); let id = new_id("act");
        self.actions.push(Action { id: id.clone(), project_id, goal_id, title, status: "planned".into(), priority: "normal".into(), planned_date: None, completed_at: None, created_at: stamp.clone(), updated_at: stamp });
        Ok(id)
    }

    pub fn set_action_status(&mut self, action_id: &str, status: String) -> Result<(), String> {
        if !["inbox", "planned", "in_progress", "completed", "cancelled"].contains(&status.as_str()) { return Err("行动状态无效".into()); }
        let action = self.actions.iter_mut().find(|action| action.id == action_id).ok_or("行动不存在")?;
        action.completed_at = (status == "completed").then(now); action.status = status; action.updated_at = now();
        Ok(())
    }

    fn require_project(&self, project_id: &str) -> Result<(), String> { self.projects.iter().any(|project| project.id == project_id).then_some(()).ok_or_else(|| "项目不存在".into()) }
    fn note_depth(&self, note_id: &str) -> usize { let mut depth = 1; let mut current = self.notes.iter().find(|note| note.id == note_id); while let Some(Some(parent_id)) = current.map(|note| note.parent_id.as_ref()) { depth += 1; current = self.notes.iter().find(|note| &note.id == parent_id); if depth > 8 { break; } } depth }
}

pub fn touch(snapshot: &mut WorkspaceSnapshot) { snapshot.revision += 1; snapshot.updated_at = now(); }
fn now() -> String { Utc::now().to_rfc3339() }
fn new_id(prefix: &str) -> String { format!("{}_{}", prefix, Ulid::new()) }
fn required(value: String, label: &str, max: usize) -> Result<String, String> { let value = value.trim().to_string(); let length = value.chars().count(); if length == 0 { Err(format!("{}不能为空", label)) } else if length > max { Err(format!("{}不能超过 {} 字", label, max)) } else { Ok(value) } }
fn clean_optional(value: Option<String>, max: usize) -> Result<Option<String>, String> { match value.map(|item| item.trim().to_string()).filter(|item| !item.is_empty()) { Some(item) if item.chars().count() > max => Err(format!("字段不能超过 {} 字", max)), other => Ok(other) } }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_project_note_goal_action_closed_loop() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("写作计划".into(), "完成系列文章".into()).unwrap();
        let folder = ws.create_note(project.clone(), None, "folder".into(), "研究".into()).unwrap();
        let note = ws.create_note(project.clone(), Some(folder), "document".into(), "第一篇".into()).unwrap();
        ws.update_note(&note, "第一篇".into(), "# 草稿".into()).unwrap();
        let goal = ws.create_goal(project.clone(), "完成十篇".into(), "numeric".into(), Some(1.0), Some(10.0), Some("篇".into()), None).unwrap();
        let action = ws.create_action(project, Some(goal), "完成提纲".into()).unwrap();
        ws.set_action_status(&action, "completed".into()).unwrap();
        assert_eq!(ws.notes.len(), 2);
        assert!(ws.actions[0].completed_at.is_some());
    }

    #[test]
    fn rejects_cross_project_goal_action() {
        let mut ws = WorkspaceSnapshot::default();
        let first = ws.create_project("A".into(), "".into()).unwrap();
        let second = ws.create_project("B".into(), "".into()).unwrap();
        let goal = ws.create_goal(first, "目标".into(), "staged".into(), None, None, None, None).unwrap();
        assert_eq!(ws.create_action(second, Some(goal), "行动".into()).unwrap_err(), "目标不属于当前项目");
    }
}
