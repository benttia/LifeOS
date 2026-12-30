use super::*;
use serde_json::json;

#[cfg(target_os = "macos")]
fn native(input: Value) -> Result<Value> {
    use std::ffi::{c_char, CStr, CString};
    unsafe extern "C" {
        fn lifeos_services(raw: *const c_char) -> *mut c_char;
        fn lifeos_services_free(ptr: *mut c_char);
    }
    let req = CString::new(input.to_string()).map_err(message)?;
    // The bridge owns the response until it is parsed and freed below.
    let response: Value = unsafe {
        let out = lifeos_services(req.as_ptr());
        if out.is_null() {
            return Err("服务不可用".into());
        }
        let parsed = serde_json::from_slice(CStr::from_ptr(out).to_bytes());
        lifeos_services_free(out);
        parsed.map_err(message)?
    };
    if let Some(error) = response["error"].as_str() {
        return Err(error.to_string());
    }
    Ok(response)
}
#[cfg(not(target_os = "macos"))]
fn native(_: Value) -> Result<Value> {
    Err("该服务需要 macOS".into())
}

#[tauri::command]
pub async fn app_access(app: tauri::AppHandle, action: String, parameters: Value) -> Result<Value> {
    let dir = app.path().app_data_dir().map_err(message)?;
    tauri::async_runtime::spawn_blocking(move || {
        lifeos::access::access(&dir, &action, parameters, |touch| {
            native(json!({"action":if touch{"touch"}else{"owner"}})).map(|_| ())
        })
    })
    .await
    .map_err(message)?
}
#[tauri::command]
pub async fn request_ai(
    endpoint: String,
    token: String,
    model: String,
    prompt: String,
) -> Result<Value> {
    if !endpoint.starts_with("https://")
        || token.is_empty()
        || token.chars().any(char::is_control)
        || model.is_empty()
        || prompt.is_empty()
        || prompt.len() > 100_000
    {
        return Err("请检查模型、凭据、HTTPS 接口及内容长度".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        native(
            json!({"action":"ai","token":token,"endpoint":endpoint,"model":model,"prompt":prompt}),
        )
    })
    .await
    .map_err(message)?
}
#[tauri::command]
pub async fn remind(title: Option<String>, body: Option<String>) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || native(json!({"action":"remind", "title":title.unwrap_or_else(||"LifeOS".into()),"body":body.unwrap_or_else(||"有新的任务提醒".into())})))
        .await
        .map_err(message)?
}
#[tauri::command]
pub async fn history(
    library: State<'_, Library>,
    action: String,
    id: String,
    expected: String,
) -> Result<Value> {
    library.with(|v| v.history(&action, &id, &expected))
}
#[tauri::command]
pub async fn migrate(library: State<'_, Library>, expected: String) -> Result<Option<usize>> {
    let folder = rfd::AsyncFileDialog::new()
        .set_title("选择一个空文件夹保存 LifeOS 资料副本")
        .pick_folder()
        .await;
    folder
        .map(|f| library.with(|v| v.copy_to(f.path(), &expected)))
        .transpose()
}
#[tauri::command]
pub async fn export_text(name: String, content: String) -> Result<bool> {
    if name.contains(['/', '\\'])
        || name.starts_with('.')
        || ![".csv", ".txt", ".md", ".json"]
            .iter()
            .any(|ext| name.to_lowercase().ends_with(ext))
    {
        return Err("导出文件名无效".into());
    }
    let Some(target) = rfd::AsyncFileDialog::new()
        .set_title("导出文件")
        .set_file_name(&name)
        .save_file()
        .await
    else {
        return Ok(false);
    };
    let path = target.path();
    if path.is_symlink() {
        return Err("请选择普通文件".into());
    }
    use std::io::Write;
    let mut tmp =
        tempfile::NamedTempFile::new_in(path.parent().ok_or("未找到目录")?).map_err(message)?;
    tmp.write_all(content.as_bytes()).map_err(message)?;
    tmp.as_file().sync_all().map_err(message)?;
    tmp.persist(path).map_err(message)?;
    Ok(true)
}

#[tauri::command]
pub async fn recover_copy(app: tauri::AppHandle) -> Result<Option<String>> {
    let dir = app.path().app_data_dir().map_err(message)?;
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_directory(dir.join("vaults"))
        .set_title("打开资料库子目录中的 versions，选择要恢复的 LifeOS 快照")
        .add_filter("LifeOS 版本快照", &["json"])
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    let Some(destination) = rfd::AsyncFileDialog::new()
        .set_title("选择空文件夹保存恢复副本")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let path = Vault::recover_copy(&dir, file.path(), destination.path())?;
    Ok(Some(path.display().to_string()))
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct WidgetTotals {
    total: u32,
    done: u32,
    due: u32,
    late: u32,
}
#[tauri::command]
pub fn publish_widget(window: tauri::WebviewWindow, summary: Option<WidgetTotals>) -> Result<()> {
    if window.label() != "main" || summary.as_ref().is_some_and(|s| s.done > s.total) {
        return Err("无效的任务摘要".into());
    }
    native(json!({"action":"widget","summary":summary})).map(|_| ())
}

pub fn thumbnail(data: String) -> Result<String> {
    let body = data.split_once(',').ok_or("封面格式错误")?.1;
    match native(json!({"action":"thumbnail","body":body})) {
        Ok(result) if result["data"].is_string() => Ok(format!(
            "data:image/png;base64,{}",
            result["data"].as_str().unwrap()
        )),
        _ => Ok(data),
    }
}

#[cfg(all(test, local_tests))]
include!("services.test.rs");
