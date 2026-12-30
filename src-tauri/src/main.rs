#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod calendar;
mod services;
mod updates;
mod widgets;

use lifeos::vault::Vault;
use serde_json::Value;
use std::{path::PathBuf, sync::Mutex};
use tauri::{Manager, State};

type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
struct Library {
    active: Mutex<Option<Vault>>,
    installing: std::sync::atomic::AtomicBool,
}

impl Library {
    fn updating(&self) -> bool {
        self.installing.load(std::sync::atomic::Ordering::Acquire)
    }
    fn ready(&self) -> Result<()> {
        if self.updating() {
            return Err("正在安装更新，请稍候".into());
        }
        Ok(())
    }
    fn with<T>(&self, action: impl FnOnce(&mut Vault) -> Result<T>) -> Result<T> {
        self.ready()?;
        let mut current = self.active.lock().map_err(|_| "资料库锁异常，请重启")?;
        self.ready()?;
        action(current.as_mut().ok_or("请先打开资料库")?)
    }
}

fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// The renderer never supplies filesystem paths. A remembered folder must still
// resolve to the same canonical location, even after a symlink is substituted.
#[tauri::command]
async fn open_vault(app: tauri::AppHandle, mode: String) -> Result<Option<Value>> {
    let data = app.path().app_data_dir().map_err(message)?;
    let selected = if mode == "select" {
        rfd::AsyncFileDialog::new()
            .set_title("选择 Obsidian 资料库或一个空文件夹")
            .pick_folder()
            .await
            .map(|handle| handle.path().to_owned())
    } else {
        None
    };
    let library = app.state::<Library>();
    let mut active = library.active.lock().map_err(|_| "请重启 LifeOS")?;
    library.ready()?;
    lifeos::library::open(&data, &mut active, &mode, selected)
}

#[tauri::command]
async fn load(library: State<'_, Library>, rebuild: bool) -> Result<Value> {
    library.with(|vault| {
        if rebuild {
            vault.rebuild()
        } else {
            vault.snapshot()
        }
    })
}

#[tauri::command]
async fn changed(library: State<'_, Library>) -> Result<bool> {
    library.with(|vault| vault.changed())
}

#[tauri::command]
async fn save(library: State<'_, Library>, expected: String, records: Vec<Value>) -> Result<Value> {
    library.with(|vault| vault.save(expected, records))
}

#[tauri::command]
async fn save_edits(
    library: State<'_, Library>,
    expected: String,
    edits: Vec<Value>,
) -> Result<Value> {
    library.with(|vault| vault.save_edits(expected, edits))
}

#[cfg(target_os = "macos")]
fn reveal(directory: PathBuf) -> Result<()> {
    // Finder is explicit: a selected folder may itself have a bundle extension.
    let status = std::process::Command::new("/usr/bin/open")
        .args(["-b", "com.apple.finder"])
        .arg(directory)
        .status()
        .map_err(|e| format!("无法打开访达：{e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("无法在访达中打开这个目录".into())
    }
}

#[cfg(not(target_os = "macos"))]
fn reveal(_: PathBuf) -> Result<()> {
    Err("当前平台暂不支持在访达中打开目录".into())
}

#[tauri::command]
async fn reveal_vault(library: State<'_, Library>) -> Result<()> {
    reveal(library.with(|vault| vault.directory(false))?)
}

#[tauri::command]
async fn reveal_backups(library: State<'_, Library>) -> Result<()> {
    reveal(library.with(|vault| vault.directory(true))?)
}

#[tauri::command]
async fn save_cover(library: State<'_, Library>, data: String) -> Result<String> {
    library.with(|v| v.save_cover(&data))
}
#[tauri::command]
async fn read_cover(
    library: State<'_, Library>,
    reference: String,
    thumbnail: Option<bool>,
) -> Result<String> {
    let data = library.with(|v| v.read_cover(&reference))?;
    if thumbnail.unwrap_or(false) && data.len() > 48_000 {
        return services::thumbnail(data);
    }
    Ok(data)
}

#[derive(Default)]
struct WidgetDestination(Mutex<Option<String>>);
#[tauri::command]
fn widget_destination(
    window: tauri::WebviewWindow,
    pending: State<'_, WidgetDestination>,
) -> Option<String> {
    if window.label() != "main" {
        return None;
    }
    pending.0.lock().ok()?.take()
}

#[cfg(target_os = "macos")]
fn widget_route(url: &tauri::Url) -> Option<String> {
    let target = url.host_str()?;
    (url.scheme() == "lifeos-journal"
        && matches!(
            target,
            "today" | "due" | "late" | "time" | "habits" | "studio"
        )
        && url.as_str() == format!("lifeos-journal://{target}"))
    .then(|| target.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Library::default())
        .manage(WidgetDestination::default())
        .on_window_event(|window, event| {
            if window.label() == "main" && window.state::<Library>().updating() {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    return;
                }
            }
            widgets::on_window_event(window, event)
        })
        .invoke_handler(tauri::generate_handler![
            updates::check_update,
            updates::install_update,
            updates::open_releases,
            open_vault,
            save_cover,
            read_cover,
            widgets::desktop_card,
            widget_destination,
            services::publish_widget,
            load,
            changed,
            save,
            save_edits,
            reveal_vault,
            reveal_backups,
            services::app_access,
            services::request_ai,
            services::remind,
            services::history,
            services::recover_copy,
            services::migrate,
            services::export_text,
            calendar::calendar
        ])
        .build(tauri::generate_context!())
        .expect("无法启动 LifeOS")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested {
                code: None,
                ref api,
                ..
            } = event
            {
                if app.state::<Library>().updating() {
                    api.prevent_exit();
                }
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                use tauri::Emitter;
                if let Some(route) = urls.iter().find_map(widget_route) {
                    if let Ok(mut pending) = app.state::<WidgetDestination>().0.lock() {
                        *pending = Some(route);
                    }
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                        let _ = window.emit_to(
                            tauri::EventTarget::window("main"),
                            "widget-destination",
                            (),
                        );
                    }
                }
            }
        });
}

#[cfg(all(test, local_tests))]
include!("main.test.rs");
