// Device-local UI lock, deliberately separate from vaults and plaintext backups.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::Path,
    sync::Mutex,
    time::{Duration, Instant},
};

#[derive(Serialize, Deserialize)]
struct Profile {
    salt: [u8; 16],
    verifier: [u8; 32],
    idle: u64,
    biometric: bool,
}

#[derive(Default)]
struct Throttle {
    attempts: u32,
    retry: Option<Instant>,
}
static LIMIT: Mutex<Throttle> = Mutex::new(Throttle {
    attempts: 0,
    retry: None,
});

#[cfg(target_os = "macos")]
fn derive(pass: &str, salt: &[u8; 16]) -> Result<[u8; 32], String> {
    unsafe extern "C" {
        fn CCKeyDerivationPBKDF(
            algorithm: u32,
            password: *const u8,
            password_len: usize,
            salt: *const u8,
            salt_len: usize,
            prf: u32,
            rounds: u32,
            derived: *mut u8,
            out_len: usize,
        ) -> i32;
    }
    let mut bytes = [0u8; 32];
    // CommonCrypto kCCPBKDF2, kCCPRFHmacAlgSHA256. Slice lengths are in bytes.
    let rc = unsafe {
        CCKeyDerivationPBKDF(
            2,
            pass.as_ptr(),
            pass.len(),
            salt.as_ptr(),
            salt.len(),
            3,
            600_000,
            bytes.as_mut_ptr(),
            bytes.len(),
        )
    };
    if rc == 0 {
        Ok(bytes)
    } else {
        Err("系统密码服务暂不可用".into())
    }
}
#[cfg(not(target_os = "macos"))]
fn derive(_pass: &str, _salt: &[u8; 16]) -> Result<[u8; 32], String> {
    Err("应用锁需要 macOS".into())
}

pub fn access(
    dir: &Path,
    action: &str,
    parameters: Value,
    auth: impl FnOnce(bool) -> Result<(), String>,
) -> Result<Value, String> {
    let mut limit = LIMIT.lock().map_err(|_| "请重启应用")?;
    let error = |e: std::io::Error| e.to_string();
    fs::create_dir_all(dir).map_err(error)?;
    let path = dir.join("app-lock.json");
    if path.is_symlink() {
        return Err("应用锁文件位置已变更".into());
    }
    let old: Option<Profile> = if path.try_exists().map_err(error)? {
        Some(
            serde_json::from_slice(&fs::read(&path).map_err(error)?)
                .map_err(|_| "应用锁配置无效")?,
        )
    } else {
        None
    };
    let status = |p: &Profile| json!({"enabled":true,"idle":p.idle,"biometric":p.biometric});
    let disabled = json!({"enabled":false,"idle":15,"biometric":false});
    if action == "state" {
        return Ok(old.as_ref().map(status).unwrap_or(disabled));
    }
    if let Some(profile) = &old {
        match action {
            "biometric" if profile.biometric => auth(true)?,
            "reset" => auth(false)?,
            "verify" | "change" | "remove" => {
                if limit.retry.is_some_and(|t| Instant::now() < t) {
                    return Err("多次验证失败，请稍后再试".into());
                }
                let pass = parameters["password"].as_str().unwrap_or("");
                let value = derive(pass, &profile.salt)?;
                let diff = value
                    .iter()
                    .zip(profile.verifier)
                    .fold(0u8, |acc, (a, b)| acc | (a ^ b));
                if diff != 0 {
                    limit.attempts += 1;
                    if limit.attempts >= 5 {
                        limit.retry = Some(Instant::now() + Duration::from_secs(30))
                    }
                    return Err("应用密码错误，请重试".into());
                }
            }
            _ => return Err("请先验证当前应用密码".into()),
        }
        *limit = Throttle::default();
        if action == "remove" {
            fs::remove_file(path).map_err(error)?;
            return Ok(disabled);
        }
        if matches!(action, "verify" | "biometric") {
            return Ok(status(profile));
        }
    } else if action != "create" {
        return Err("请先设置应用密码".into());
    }
    let next = parameters["next"].as_str().unwrap_or_default();
    if !(6..=128).contains(&next.trim().chars().count()) || next.len() > 512 {
        return Err("请输入 6 到 128 位应用密码".into());
    }
    let mut salt = [0; 16];
    fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut salt))
        .map_err(error)?;
    let profile = Profile {
        verifier: derive(next, &salt)?,
        salt,
        idle: parameters["idle"].as_u64().unwrap_or(15).min(1440),
        biometric: parameters["biometric"].as_bool().unwrap_or(false),
    };
    let tmp = tempfile::NamedTempFile::new_in(dir).map_err(error)?;
    serde_json::to_writer(tmp.as_file(), &profile).map_err(|_| "无法保存密码")?;
    tmp.as_file().sync_all().map_err(error)?;
    if old.is_some() {
        tmp.persist(&path).map_err(|e| e.to_string())?;
    } else {
        tmp.persist_noclobber(&path).map_err(|e| e.to_string())?;
    }
    Ok(status(&profile))
}

#[cfg(all(test, local_tests))]
include!("access.test.rs");
