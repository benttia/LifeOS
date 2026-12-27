// Floating cards never load a second copy of the vault. The host owns all
// actions and renders only the configured, scoped view into a child webview.
use serde_json::{json, Value};
use tauri::{
    Emitter, EventTarget, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

const PREFIX: &str = "desk-";
type Result = std::result::Result<(), String>;

fn send_host(window: &Window, event: &str, data: Value) {
    let _ = window.emit_to(
        EventTarget::window("main"),
        "desktop-host",
        json!({"label":window.label(), "event":event, "data":data}),
    );
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() == "main" {
        // When the user actually closes the app, leave the saved card layout
        // intact. Minimize and move-to-background keep the cards operational.
        if matches!(event, WindowEvent::Destroyed) {
            for (label, child) in window.webview_windows() {
                if label.starts_with(PREFIX) {
                    let _ = child.destroy();
                }
            }
        }
        return;
    }
    if !window.label().starts_with(PREFIX) {
        return;
    }
    match event {
        WindowEvent::Moved(pos) if pos.x > -30000 && pos.y > -30000 => {
            send_host(window, "move", json!({"x":pos.x,"y":pos.y}))
        }
        WindowEvent::Resized(size) if size.width > 0 && size.height > 0 => {
            let scale = window.scale_factor().unwrap_or(1.0);
            let logical = size.to_logical::<u32>(scale);
            send_host(
                window,
                "resize",
                json!({"w":logical.width,"h":logical.height}),
            );
        }
        WindowEvent::CloseRequested { .. } => send_host(window, "closed", Value::Null),
        _ => {}
    }
}

fn error(e: tauri::Error) -> String {
    format!("桌面浮窗操作失败 · {e}")
}
fn restore_position(host: &WebviewWindow, data: &Value) -> Option<PhysicalPosition<i32>> {
    let x = i32::try_from(data["x"].as_i64()?).ok()?;
    let y = i32::try_from(data["y"].as_i64()?).ok()?;
    // A disconnected secondary display should never strand the title bar.
    host.available_monitors()
        .ok()?
        .into_iter()
        .any(|m| {
            let pos = m.position();
            let size = m.size();
            x >= pos.x
                && x < pos.x + size.width as i32 - 120
                && y >= pos.y
                && y < pos.y + size.height as i32 - 80
        })
        .then_some(PhysicalPosition::new(x, y))
}

fn focus_main(window: &WebviewWindow) -> Result {
    let host = window
        .get_webview_window("main")
        .ok_or("请重新打开 LifeOS")?;
    host.unminimize().map_err(error)?;
    host.show().map_err(error)?;
    host.set_focus().map_err(error)
}

#[tauri::command]
pub async fn desktop_card(
    window: WebviewWindow,
    action: String,
    label: String,
    data: Value,
) -> Result {
    let name = window.label();
    if name.starts_with(PREFIX) {
        return match action.as_str() {
            "focus" => focus_main(&window),
            "ready" | "choose" => window
                .emit_to(
                    EventTarget::window("main"),
                    "desktop-host",
                    json!({"label":name,"event":action,"data":data}),
                )
                .map_err(error),
            _ => Err("浮窗不支持此操作".into()),
        };
    }
    if name != "main"
        || !label.starts_with(PREFIX)
        || label.len() > 96
        || !label
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("无效的浮窗标识".into());
    }
    let current = window.get_webview_window(&label);
    match action.as_str() {
        "open" => {
            let w = data["w"].as_f64().unwrap_or(350.).clamp(255., 1200.);
            let h = data["h"].as_f64().unwrap_or(310.).clamp(175., 1200.);
            let pin = data["layer"] == "top";
            let bottom = data["layer"] == "desktop";
            if let Some(card) = current {
                if data["resetSize"] == true {
                    card.set_size(tauri::LogicalSize::new(w, h))
                        .map_err(error)?;
                }
                card.set_always_on_top(false).map_err(error)?;
                card.set_always_on_bottom(bottom).map_err(error)?;
                if pin {
                    card.set_always_on_top(true).map_err(error)?;
                }
                if data["reveal"] == true {
                    card.unminimize().map_err(error)?;
                    if !bottom {
                        card.set_focus().map_err(error)?;
                    }
                }
                return Ok(());
            }
            let card = WebviewWindowBuilder::new(
                window.app_handle(),
                &label,
                WebviewUrl::App("index.html".into()),
            )
            .title("LifeOS")
            .inner_size(w, h)
            .min_inner_size(255., 175.)
            .visible(false)
            .focused(false)
            .resizable(true)
            .always_on_top(pin)
            .always_on_bottom(bottom)
            .disable_drag_drop_handler()
            .build()
            .map_err(error)?;
            if let Some(pos) = restore_position(&window, &data) {
                card.set_position(pos).map_err(error)?;
            }
            Ok(())
        }
        "remove" => {
            if let Some(card) = current {
                card.destroy().map_err(error)
            } else {
                Ok(())
            }
        }
        "focus" => focus_main(&window),
        "state" | "reply" => {
            if let Some(card) = current {
                card.emit_to(
                    EventTarget::window(label),
                    "desktop-view",
                    json!({"event":action,"data":data}),
                )
                .map_err(error)?;
                if action == "state" && data["ready"] == true {
                    card.show().map_err(error)?
                }
            }
            Ok(())
        }
        _ => Err("未知的浮窗操作".into()),
    }
}
