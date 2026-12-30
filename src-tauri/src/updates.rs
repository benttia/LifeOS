// Only the main window can request an update. The renderer never selects a URL,
// signing key, archive, destination or executable.
use super::{Library, Result};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

const RELEASES: &str = "https://github.com/benttia/LifeOS/releases";
const MAX_BYTES: u64 = 128 * 1024 * 1024;
const OFFLINE: &str = "无法连接 GitHub 更新服务，请检查网络后重试。离线时仍可正常使用。";

fn main_only(window: &WebviewWindow) -> Result<()> {
    if window.label() != "main" {
        return Err("请在主窗口检查更新".into());
    }
    Ok(())
}

struct Installing<'a>(&'a AtomicBool);
impl<'a> Installing<'a> {
    fn begin(flag: &'a AtomicBool) -> Result<Self> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "正在更新，请稍候")?;
        Ok(Self(flag))
    }
}
impl Drop for Installing<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release)
    }
}

fn validate(version: &str, url: &str, size: u64) -> Result<()> {
    let v = semver::Version::parse(version).map_err(|_| "版本号无效")?;
    if !v.pre.is_empty()
        || !v.build.is_empty()
        || v <= semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap()
    {
        return Err("仅支持升级到更新的正式版".into());
    }
    let expected = format!("{RELEASES}/download/v{v}/LifeOS-{v}-macOS-arm64.app.tar.gz");
    if url != expected || !(1..=MAX_BYTES).contains(&size) {
        return Err("更新来源或安装包大小异常，已停止更新".into());
    }
    Ok(())
}

fn size(update: &Update) -> u64 {
    update.raw_json["platforms"]["darwin-aarch64"]["size"]
        .as_u64()
        .unwrap_or_default()
}

async fn lookup(app: &AppHandle) -> Result<Option<Update>> {
    if !cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        return Err("此版本仅提供 Apple 芯片 Mac 的在线更新".into());
    }
    let service = app
        .updater_builder()
        .timeout(Duration::from_secs(18))
        .build()
        .map_err(|_| "更新配置无效，请从正式发布页获取安装包")?;
    let response = match service.check().await {
        Err(Error::Reqwest(_) | Error::Network(_)) => service.check().await,
        other => other,
    };
    let update = response.map_err(|e| match e {
        Error::Serialization(_) | Error::TargetsNotFound(_) | Error::TargetNotFound(_) => {
            "暂时没有适用于当前设备的有效更新说明"
        }
        _ => OFFLINE,
    })?;
    if let Some(ref u) = update {
        validate(&u.version, u.download_url.as_str(), size(u))?;
        if u.signature.is_empty() || u.body.as_ref().is_some_and(|s| s.len() > 12000) {
            return Err("更新说明或签名不完整，请稍后重试".into());
        }
    }
    Ok(update)
}

#[tauri::command]
pub async fn check_update(window: WebviewWindow) -> Result<Option<Value>> {
    main_only(&window)?;
    let update = lookup(window.app_handle()).await?;
    Ok(update.map(|u| {
        json!({
             "version":u.version,
             "notes":u.body.as_deref().unwrap_or_default(),
             "date":u.raw_json["pub_date"].as_str(),
             "size":size(&u)
        })
    }))
}

fn progress(app: &AppHandle, stage: &str, downloaded: u64, total: u64) {
    let _ = app.emit_to(
        "main",
        "lifeos-update-progress",
        json!({"stage":stage,"downloaded":downloaded,"total":total}),
    );
}

fn mac_bundle() -> Result<PathBuf> {
    let exe = std::env::current_exe().map_err(|_| "无法确定应用位置")?;
    let root = exe.ancestors().nth(3).ok_or("无法定位当前客户端")?;
    if !cfg!(target_os = "macos")
        || root.extension().is_none_or(|ext| ext != "app")
        || root.join("Contents/MacOS/lifeos") != exe
        || root.is_symlink()
        || root
            .components()
            .any(|c| c.as_os_str() == "AppTranslocation")
        || root
            .parent()
            .is_some_and(|p| p.starts_with("/Volumes") && p.join("Applications").is_symlink())
    {
        return Err("请先把 LifeOS 拖到「应用程序」文件夹，再打开并更新。".into());
    }
    Ok(root.to_owned())
}

// Keep one independently recoverable archive of the running app. The plugin
// separately performs an atomic bundle swap or rolls back a failed replacement.
fn archive_current(data: &Path, current: &Path) -> Result<()> {
    let failed = "无法备份现有客户端，请检查可用空间和目录权限";
    let folder = data.join("updates");
    if folder.is_symlink() {
        return Err(failed.into());
    }
    std::fs::create_dir_all(&folder).map_err(|_| failed)?;
    let tmp = tempfile::tempdir_in(&folder).map_err(|_| failed)?;
    let zip = tmp.path().join("previous.zip");
    let archived = Command::new("/usr/bin/ditto")
        .args(["-c", "-k", "--sequesterRsrc", "--keepParent"])
        .arg(current)
        .arg(&zip)
        .output()
        .is_ok_and(|o| o.status.success());
    if !archived
        || !Command::new("/usr/bin/unzip")
            .arg("-tq")
            .arg(&zip)
            .output()
            .is_ok_and(|o| o.status.success())
    {
        return Err(failed.into());
    }
    std::fs::rename(zip, folder.join("LifeOS-previous.zip")).map_err(|_| failed.into())
}

fn verify_app(bundle: &Path, version: &str) -> Result<()> {
    let failed = "新版本的主程序或小组件校验未通过，已取消安装。";
    for (path, id) in [
        (bundle.to_owned(), "app.lifeos.journal"),
        (
            bundle.join("Contents/PlugIns/LifeToday.appex"),
            "app.lifeos.journal.today",
        ),
    ] {
        let plist = path.join("Contents/Info.plist");
        for (key, wanted) in [
            ("CFBundleIdentifier", id),
            ("CFBundleShortVersionString", version),
        ] {
            let out = Command::new("/usr/bin/plutil")
                .args(["-extract", key, "raw"])
                .arg(&plist)
                .output()
                .map_err(|_| failed)?;
            if !out.status.success() || String::from_utf8_lossy(&out.stdout).trim() != wanted {
                return Err(failed.into());
            }
        }
    }
    if !Command::new("/usr/bin/codesign")
        .args(["--verify", "--strict", "--deep"])
        .arg(bundle)
        .output()
        .is_ok_and(|o| o.status.success())
    {
        return Err(failed.into());
    }
    Ok(())
}

// Use the same signed Tauri installer in a disposable folder to verify the
// final bundle (including its native widget) before touching any live files.
fn preflight(app: &AppHandle, update: &Update, bytes: &[u8]) -> Result<()> {
    let failed = "无法展开或验证更新，请检查磁盘空间并重新下载。";
    let temp = tempfile::tempdir().map_err(|_| failed)?;
    let stage = temp.path().join("LifeOS.app");
    std::fs::create_dir(&stage).map_err(|_| failed)?;
    let test = app
        .updater_builder()
        .executable_path(stage.join("Contents/MacOS/lifeos"))
        .build()
        .map_err(|_| failed)?
        .restore_update(update.raw_json.clone())
        .map_err(|_| failed)?
        .ok_or(failed)?;
    test.install(bytes).map_err(|_| failed)?;
    verify_app(&stage, &update.version)
}

fn apply(app: &AppHandle, bundle: &Path, update: Update, bytes: Vec<u8>) -> Result<()> {
    let count = bytes.len() as u64;
    preflight(app, &update, &bytes)?;
    progress(app, "backup", count, count);
    let state = app.state::<Library>();
    let live = state
        .active
        .try_lock()
        .map_err(|_| "资料库正在保存，请稍后重试")?;
    let data = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法访问本地备份目录")?;
    let backup = lifeos::library::prepare_update(&data, live.as_ref())?;
    archive_current(&data, bundle)?;
    backup.verify()?;
    progress(app, "install", count, count);
    update.install(&bytes).map_err(|err| match err {
        Error::PreviousAppNotRestored(path) => format!(
            "安装中断，原版本保存在 {}。请使用原版本或重新下载安装包。",
            path.display()
        ),
        _ => format!(
            "未能替换应用。请检查安装目录的写入权限或手动安装。原版备份位于 {}。",
            data.join("updates/LifeOS-previous.zip").display()
        ),
    })?;
    Ok(())
}

#[tauri::command]
pub async fn install_update(window: WebviewWindow, version: String) -> Result<()> {
    main_only(&window)?;
    let app = window.app_handle().clone();
    let state = app.state::<Library>();
    let _guard = Installing::begin(&state.installing)?;
    let root = mac_bundle()?;
    // Recheck at the time of consent. Never silently substitute a different release.
    let mut u = lookup(&app)
        .await?
        .filter(|u| u.version == version)
        .ok_or("可用版本已改变，请重新检查更新")?;
    u.timeout = Some(Duration::from_secs(300));
    let total = size(&u);
    progress(&app, "download", 0, total);
    let mut received = 0u64;
    let mut last = Instant::now();
    let bytes = u
        .download(
            |chunk, _| {
                received += chunk as u64;
                if last.elapsed() >= Duration::from_millis(90) || received == total {
                    progress(&app, "download", received, total);
                    last = Instant::now();
                }
            },
            || {},
        )
        .await
        .map_err(|err| match err {
            Error::Network(_) | Error::Reqwest(_) => {
                "更新下载失败，请检查网络并重试。原版本可以继续使用。"
            }
            _ => "安装包签名或版本校验失败，已停止更新。请重新检查正式版本。",
        })?;
    if bytes.len() as u64 != total {
        return Err("下载内容不完整，已取消安装。请重试。".into());
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || apply(&handle, &root, u, bytes))
        .await
        .map_err(|_| "安装未完成，请重新启动并检查版本")??;
    progress(&app, "restart", total, total);
    app.restart()
}

#[tauri::command]
pub fn open_releases(window: WebviewWindow) -> Result<()> {
    main_only(&window)?;
    if Command::new("/usr/bin/open").arg(RELEASES).spawn().is_err() {
        return Err("无法打开 GitHub 发布页".into());
    }
    Ok(())
}

#[cfg(all(test, local_tests))]
include!("updates.test.rs");
