use crate::{domain::WorkspaceSnapshot, repository::WorkspaceRepository, AppState};
use serde::Deserialize;
use tauri::{AppHandle, Manager, State};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectInput {
    expected_revision: u64,
    name: String,
    description: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNoteInput {
    expected_revision: u64,
    project_id: String,
    parent_id: Option<String>,
    kind: String,
    title: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNoteInput {
    expected_revision: u64,
    note_id: String,
    title: String,
    content: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateGoalInput {
    expected_revision: u64,
    project_id: String,
    title: String,
    r#type: String,
    current_value: Option<f64>,
    target_value: Option<f64>,
    unit: Option<String>,
    deadline: Option<String>,
    source_note_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGoalInput {
    expected_revision: u64,
    goal_id: String,
    title: String,
    current_value: Option<f64>,
    target_value: Option<f64>,
    unit: Option<String>,
    deadline: Option<String>,
    status: String,
    source_note_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateActionInput {
    expected_revision: u64,
    project_id: String,
    goal_id: Option<String>,
    title: String,
    source_note_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetActionStatusInput {
    expected_revision: u64,
    action_id: String,
    status: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreLatestBackupInput {
    expected_revision: Option<u64>,
}

fn repository(app: &AppHandle) -> Result<WorkspaceRepository, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    Ok(WorkspaceRepository::new(&path))
}
fn locked<T>(
    state: State<'_, AppState>,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let _guard = state
        .write_lock
        .lock()
        .map_err(|_| "工作区写锁不可用".to_string())?;
    operation()
}

#[tauri::command]
pub fn load_workspace(app: AppHandle) -> Result<WorkspaceSnapshot, String> {
    repository(&app)?.load()
}
#[tauri::command]
pub fn create_project(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateProjectInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.create_project(input.name, input.description)?;
            Ok(())
        })
    })
}
#[tauri::command]
pub fn create_note(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateNoteInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.create_note(input.project_id, input.parent_id, input.kind, input.title)?;
            Ok(())
        })
    })
}
#[tauri::command]
pub fn update_note(
    app: AppHandle,
    state: State<'_, AppState>,
    input: UpdateNoteInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.update_note(&input.note_id, input.title, input.content)
        })
    })
}
#[tauri::command]
pub fn create_goal(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateGoalInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.create_goal(
                input.project_id,
                input.title,
                input.r#type,
                input.current_value,
                input.target_value,
                input.unit,
                input.deadline,
                input.source_note_ids,
            )?;
            Ok(())
        })
    })
}
#[tauri::command]
pub fn update_goal(
    app: AppHandle,
    state: State<'_, AppState>,
    input: UpdateGoalInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.update_goal(
                &input.goal_id,
                input.title,
                input.current_value,
                input.target_value,
                input.unit,
                input.deadline,
                input.status,
                input.source_note_ids,
            )
        })
    })
}
#[tauri::command]
pub fn create_action(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateActionInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.create_action(
                input.project_id,
                input.goal_id,
                input.title,
                input.source_note_ids,
            )?;
            Ok(())
        })
    })
}
#[tauri::command]
pub fn set_action_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetActionStatusInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.mutate(input.expected_revision, |ws| {
            ws.set_action_status(&input.action_id, input.status)
        })
    })
}
#[tauri::command]
pub fn restore_latest_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RestoreLatestBackupInput,
) -> Result<WorkspaceSnapshot, String> {
    locked(state, || {
        repository(&app)?.restore_latest_backup(input.expected_revision)
    })
}
