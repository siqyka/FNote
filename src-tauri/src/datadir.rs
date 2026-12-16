use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::config::{load_config, save_config};
use crate::notes::{BODY_CACHE, NOTES_LOCK, read_metadata_notes};

#[derive(Debug, Clone, Serialize)]
pub(crate) struct DataDirInfo {
    dir: String,
    is_default: bool,
    notice: Option<String>,
}

pub(crate) fn default_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app
        .path()
        .data_dir()
        .map(|dir| dir.join("fnote"))
        .map_err(|err| format!("无法定位数据目录: {err}"))
}

pub(crate) fn resolve_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let config = load_config(app);
    match config.data_dir {
        Some(dir) if !dir.trim().is_empty() => Ok(PathBuf::from(dir.trim())),
        _ => default_data_dir(app),
    }
}

fn paths_refer_to_same_dir(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

fn copy_dir_files(from: &Path, to: &Path, overwrite: bool) -> Result<(), String> {
    if !from.exists() {
        return Ok(());
    }
    fs::create_dir_all(to).map_err(|err| format!("创建目录失败: {err}"))?;
    let entries = fs::read_dir(from).map_err(|err| format!("读取目录失败: {err}"))?;
    for entry in entries {
        let entry = entry.map_err(|err| format!("读取目录失败: {err}"))?;
        let source = entry.path();
        if !source.is_file() {
            continue;
        }
        let target = to.join(entry.file_name());
        copy_data_file(&source, &target, overwrite)?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn data_dir_info(app: AppHandle) -> Result<DataDirInfo, String> {
    let default_dir = default_data_dir(&app)?;
    let dir = resolve_data_dir(&app)?;
    Ok(DataDirInfo {
        is_default: dir == default_dir,
        dir: dir.to_string_lossy().to_string(),
        notice: None,
    })
}

fn copy_data_file(from: &Path, to: &Path, overwrite: bool) -> Result<(), String> {
    if !from.exists() {
        return Ok(());
    }
    if to.exists() && !overwrite {
        return Ok(());
    }
    fs::copy(from, to)
        .map(|_| ())
        .map_err(|err| format!("迁移 {} 失败: {err}", from.display()))
}

fn prepare_target_dir(current_dir: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|err| format!("无法创建目标文件夹: {err}"))?;
    if let (Ok(current), Ok(canonical_target)) =
        (fs::canonicalize(current_dir), fs::canonicalize(target))
    {
        if canonical_target.starts_with(&current) {
            return Err("不能选择当前数据目录内部的文件夹".to_string());
        }
    }
    let probe = target.join(".fnote-write-test");
    fs::write(&probe, b"ok").map_err(|err| format!("目标文件夹不可写: {err}"))?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

fn copy_current_data(current_dir: &Path, target: &Path) -> Result<(), String> {
    copy_dir_files(&current_dir.join("notes"), &target.join("notes"), true)?;
    for name in [
        "categories.json",
        "categories.json.bak",
        "notes.json.bak",
        "notes.json",
    ] {
        copy_data_file(&current_dir.join(name), &target.join(name), true)?;
    }
    Ok(())
}

fn copy_or_adopt_data(
    current_dir: &Path,
    target: &Path,
    reset_to_default: bool,
    notice: &mut Option<String>,
) -> Result<bool, String> {
    // Explicitly chosen folder: adopt notes already living there instead of
    // destroying them. Restoring the default folder or choosing an empty one
    // carries the current notes along.
    let target_has_notes = target.join("notes.json").exists();
    if target_has_notes && !reset_to_default {
        read_metadata_notes(&target.join("notes.json")).map_err(|_| {
            "目标文件夹已有 notes.json 但无法读取（可能已损坏），未切换数据目录".to_string()
        })?;
        *notice = Some(
            "目标文件夹已有笔记，已显示该文件夹里的笔记；原位置的笔记仍保留在旧文件夹中。"
                .to_string(),
        );
        Ok(false)
    } else {
        copy_current_data(current_dir, target)?;
        Ok(true)
    }
}

fn remove_old_file(path: &Path, failures: &mut Vec<String>) {
    match fs::remove_file(path) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => failures.push(format!("{}: {err}", path.display())),
    }
}

fn remove_old_dir(path: &Path, failures: &mut Vec<String>) {
    match fs::remove_dir_all(path) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => failures.push(format!("{}: {err}", path.display())),
    }
}

/// Remove FNote data from the old directory after a successful copy migration.
/// Never touches config.json or unrelated files.
fn cleanup_old_data_dir(current_dir: &Path) -> Vec<String> {
    let mut failures = Vec::new();
    for name in [
        "notes.json",
        "notes.json.bak",
        "categories.json",
        "categories.json.bak",
    ] {
        remove_old_file(&current_dir.join(name), &mut failures);
    }
    remove_old_dir(&current_dir.join("notes"), &mut failures);
    failures
}

fn save_data_dir_config(
    app: &AppHandle,
    target: &Path,
    default_dir: &Path,
) -> Result<bool, String> {
    let mut config = load_config(app);
    let is_default = paths_refer_to_same_dir(target, default_dir);
    config.data_dir = if is_default {
        None
    } else {
        Some(target.to_string_lossy().to_string())
    };
    save_config(app, &config)?;
    if let Ok(mut slot) = BODY_CACHE.lock() {
        *slot = None;
    }
    Ok(is_default)
}

#[tauri::command]
pub(crate) fn set_data_dir(app: AppHandle, path: Option<String>) -> Result<DataDirInfo, String> {
    let _guard = NOTES_LOCK
        .lock()
        .map_err(|_| "数据锁被占用，请稍后重试".to_string())?;
    let default_dir = default_data_dir(&app)?;
    let current_dir = resolve_data_dir(&app)?;
    let reset_to_default = !matches!(&path, Some(value) if !value.trim().is_empty());
    let target = match path {
        Some(value) if !value.trim().is_empty() => PathBuf::from(value.trim()),
        _ => default_dir.clone(),
    };
    if !target.is_absolute() {
        return Err("请选择一个绝对路径的文件夹".to_string());
    }
    if target == current_dir {
        return Ok(DataDirInfo {
            is_default: paths_refer_to_same_dir(&target, &default_dir),
            dir: target.to_string_lossy().to_string(),
            notice: None,
        });
    }

    prepare_target_dir(&current_dir, &target)?;
    let mut notice = None;
    let migrated = copy_or_adopt_data(&current_dir, &target, reset_to_default, &mut notice)?;
    let is_default = save_data_dir_config(&app, &target, &default_dir)?;
    if migrated {
        let failures = cleanup_old_data_dir(&current_dir);
        if !failures.is_empty() {
            let cleanup_notice = format!(
                "已切换到新位置，但旧位置的部分数据未能清理：{}",
                failures.join("；")
            );
            notice = Some(match notice {
                Some(existing) => format!("{existing} {cleanup_notice}"),
                None => cleanup_notice,
            });
        }
    }
    Ok(DataDirInfo {
        dir: target.to_string_lossy().to_string(),
        is_default,
        notice,
    })
}
