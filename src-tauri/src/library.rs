//! Remember the current library and the way back from the example library.
//! Paths come only from the native picker, the current vault or our local preferences.
use crate::vault::Vault;
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};

type Result<T> = std::result::Result<T, String>;
const DEMO: &str = "LifeOS 示例库";

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn remember(file: &Path, folder: Option<&Path>) -> Result<()> {
    let temp = tempfile::NamedTempFile::new_in(file.parent().unwrap()).map_err(err)?;
    serde_json::to_writer(temp.as_file(), &folder).map_err(err)?;
    temp.as_file().sync_all().map_err(err)?;
    temp.persist(file).map_err(err)?;
    Ok(())
}

fn remembered(file: &Path) -> Result<Option<PathBuf>> {
    if file.is_symlink() {
        return Err("资料库配置位置已变更，请重新选择".into());
    }
    if !file.try_exists().map_err(err)? {
        return Ok(None);
    }
    serde_json::from_slice(&fs::read(file).map_err(err)?).map_err(err)
}

fn checked(path: PathBuf) -> Result<PathBuf> {
    if !path.is_dir() || path.canonicalize().map_err(err)? != path {
        return Err("上次的资料库已移动或无法访问，请在设置中重新选择".into());
    }
    Ok(path)
}

// The updater owns these non-blocking locks from the final backup until it
// commits or aborts. Keep the paths and source revisions independent of the UI.
pub struct UpdateBackup {
    data: PathBuf,
    paths: Vec<PathBuf>,
    vaults: Vec<(Vault, fs::File, Option<String>)>,
}

fn update_paths(data: &Path) -> Result<Vec<PathBuf>> {
    let demo = data.join(DEMO);
    let mut paths = vec![];
    if let Some(current) = remembered(&data.join("library.json"))? {
        paths.push(checked(current)?);
    }
    if paths.first() == Some(&demo) {
        if let Some(previous) = remembered(&data.join("before-demo.json"))?.filter(|p| p != &demo) {
            paths.push(checked(previous)?);
        }
    }
    // A first visit to the example library need not have a return pointer.
    if paths.is_empty() || paths.as_slice() == [demo] {
        let local = data.join("LifeOS Vault");
        if local.try_exists().map_err(err)? {
            paths.push(checked(local)?);
        }
    }
    Ok(paths)
}

pub fn prepare_update(data: &Path, active: Option<&Vault>) -> Result<UpdateBackup> {
    fs::create_dir_all(data).map_err(err)?;
    let data = data.canonicalize().map_err(err)?;
    let paths = update_paths(&data)?;
    let selected = active.map(|v| v.directory(false)).transpose()?;
    if selected.is_some() && selected.as_ref() != paths.first() {
        return Err("当前资料库已切换，请重新打开 LifeOS 后再更新".into());
    }
    let mut vaults = Vec::new();
    for path in &paths {
        let opened;
        let vault = match active.filter(|_| selected.as_ref() == Some(path)) {
            Some(vault) => vault,
            None => {
                opened = Vault::open(path.clone(), data.clone())?;
                &opened
            }
        };
        vaults.push(vault.stage_update()?);
    }
    Ok(UpdateBackup {
        data,
        paths,
        vaults,
    })
}

impl UpdateBackup {
    pub fn verify(&self) -> Result<()> {
        if update_paths(&self.data)? != self.paths {
            return Err("备份后切换了资料库，请重新检查更新".into());
        }
        for (vault, _lock, checkpoint) in &self.vaults {
            vault.verify_staged_update(checkpoint.as_deref())?;
        }
        Ok(())
    }
}

pub fn open(
    data: &Path,
    active: &mut Option<Vault>,
    mode: &str,
    selected: Option<PathBuf>,
) -> Result<Option<Value>> {
    fs::create_dir_all(data).map_err(err)?;
    let data = data.canonicalize().map_err(err)?;
    let last = data.join("library.json");
    let prior = data.join("before-demo.json");
    let demo = data.join(DEMO);
    let path = match mode {
        "resume" => match remembered(&last)? {
            Some(p) => checked(p)?,
            None => return Ok(None),
        },
        "return" => {
            if active
                .as_ref()
                .and_then(|v| v.directory(false).ok())
                .as_ref()
                != Some(&demo)
            {
                return Err("当前未在示例库中".into());
            }
            let previous = remembered(&prior)?
                .filter(|p| p != &demo)
                .ok_or("没有可返回的资料库，请在设置中选择")?;
            checked(previous)?
        }
        "demo" | "local" => {
            let path = if mode == "demo" {
                demo.clone()
            } else {
                data.join("LifeOS Vault")
            };
            if path.is_symlink() {
                return Err("资料库位置已更改，请重新选择".into());
            }
            fs::create_dir_all(&path).map_err(err)?;
            checked(path)?
        }
        "select" => match selected {
            Some(p) => p.canonicalize().map_err(err)?,
            None => return Ok(None),
        },
        _ => return Err("未知的打开方式".into()),
    };
    let mut vault = Vault::open(path.clone(), data)?;
    let mut snapshot = vault.snapshot()?;
    if path == demo {
        // A cancelled picker or a failed open never changes the active vault.
        // A second visit while already in the demo must not overwrite the way back.
        if mode != "resume" {
            let previous = active.as_ref().map(|v| v.directory(false)).transpose()?;
            if previous.as_ref() != Some(&demo) {
                remember(&prior, previous.as_deref())?;
            }
        }
        snapshot["demo"] = Value::Bool(true);
        snapshot["canReturn"] =
            Value::Bool(remembered(&prior).ok().flatten().is_some_and(|p| p != demo));
    }
    if mode != "resume" {
        remember(&last, Some(&path))?;
    }
    *active = Some(vault);
    Ok(Some(snapshot))
}

#[cfg(all(test, local_tests))]
include!("library.test.rs");
