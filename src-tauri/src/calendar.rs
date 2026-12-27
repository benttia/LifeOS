use serde_json::{json, Value};

/// A snapshot covers [start, end). An empty selection never reads event details.
#[tauri::command]
pub async fn calendar(
    request: bool,
    ids: Vec<String>,
    start: String,
    end: String,
) -> Result<Value, String> {
    #[cfg(target_os = "macos")]
    {
        let args = json!({"request":request, "ids":ids, "start":start, "end":end});
        tauri::async_runtime::spawn_blocking(move || read_snapshot(args))
            .await
            .map_err(|_| "日历读取任务中断，请重试".to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (request, ids, start, end);
        Ok(json!({"status":"unsupported", "calendars":[], "events":[]}))
    }
}

#[cfg(target_os = "macos")]
fn read_snapshot(args: Value) -> Result<Value, String> {
    use std::ffi::{c_char, CStr, CString};
    unsafe extern "C" {
        fn lifeos_calendar(input: *const c_char) -> *mut c_char;
        fn lifeos_calendar_free(result: *mut c_char);
    }

    let input = CString::new(args.to_string()).map_err(|_| "日历参数无效")?;
    // SAFETY: the input outlives the synchronous call. The native bridge returns
    // null or one owned, NUL-terminated string, released by its companion function.
    let response: Value = unsafe {
        let ptr = lifeos_calendar(input.as_ptr());
        if ptr.is_null() {
            return Err("日历服务不可用，请稍后重试".to_string());
        }
        let parsed = serde_json::from_slice(CStr::from_ptr(ptr).to_bytes());
        lifeos_calendar_free(ptr);
        parsed.map_err(|_| "日历结果解析失败")?
    };
    if let Some(message) = response["error"].as_str() {
        return Err(message.to_owned());
    }
    Ok(response)
}

#[cfg(all(test, local_tests))]
include!("calendar.test.rs");
