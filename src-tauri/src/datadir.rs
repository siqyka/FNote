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

/// Earlier builds stored notes and config under `%APPDATA%\com.siqyka.fnote`.
/// Copy them into the new `%APPDATA%\fnote` folder once, without overwriting
/// anything the user already has there.
pub(crate) fn migrate_legacy_data(app: &AppHandle) {
    let Ok(new_dir) = default_data_dir(app) else {
        return;
    };
    let Ok(base) = app.path().data_dir() else {
        return;
    };
    let old_dir = base.join("com.siqyka.fnote");
    if old_dir == new_dir || !old_dir.exists() {
        return;
    }
    if let Err(err) = fs::create_dir_all(&new_dir) {
        eprintln!("迁移旧数据失败，无法创建 {}: {err}", new_dir.display());
        return;
    }
    for name in [
        "notes.json",
        "notes.json.bak",
        "categories.json",
        "categories.json.bak",
        "config.json",
    ] {
        let from = old_dir.join(name);
        let to = new_dir.join(name);
        if from.exists() && !to.exists() {
            if let Err(err) = fs::copy(&from, &to) {
                eprintln!("迁移 {} 失败: {err}", from.display());
            }
        }
    }
    let old_notes = old_dir.join("notes");
    let new_notes = new_dir.join("notes");
    if old_notes.exists() {
        copy_missing_files(&old_notes, &new_notes);
    }
}

fn copy_missing_files(from: &Path, to: &Path) {
    if let Err(err) = fs::create_dir_all(to) {
        eprintln!("迁移旧数据失败，无法创建 {}: {err}", to.display());
        return;
    }
    let entries = match fs::read_dir(from) {
        Ok(entries) => entries,
        Err(err) => {
            eprintln!("迁移旧数据失败，无法读取 {}: {err}", from.display());
            return;
        }
    };
    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(err) => {
                eprintln!(
                    "迁移旧数据失败，无法读取 {} 的目录项: {err}",
                    from.display()
                );
                continue;
            }
        };
        let source = entry.path();
        if !source.is_file() {
            continue;
        }
        let target = to.join(entry.file_name());
        if target.exists() {
            continue;
        }
        if let Err(err) = fs::copy(&source, &target) {
            eprintln!("迁移 {} 失败: {err}", source.display());
        }
    }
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

    fs::create_dir_all(&target).map_err(|err| format!("无法创建目标文件夹: {err}"))?;
    let probe = target.join(".fnote-write-test");
    fs::write(&probe, b"ok").map_err(|err| format!("目标文件夹不可写: {err}"))?;
    let _ = fs::remove_file(&probe);

    // Explicitly chosen folder: adopt notes already living there instead of
    // destroying them. Restoring the default folder or choosing an empty one
    // carries the current notes along.
    let target_has_notes = target.join("notes.json").exists();
    let mut notice = None;
    if target_has_notes && !reset_to_default {
        read_metadata_notes(&target.join("notes.json")).map_err(|_| {
            "目标文件夹已有 notes.json 但无法读取（可能已损坏），未切换数据目录".to_string()
        })?;
        notice = Some(
            "目标文件夹已有笔记，已显示该文件夹里的笔记；原位置的笔记仍保留在旧文件夹中。"
                .to_string(),
        );
    } else {
        copy_dir_files(&current_dir.join("notes"), &target.join("notes"), true)?;
        copy_data_file(
            &current_dir.join("categories.json"),
            &target.join("categories.json"),
            true,
        )?;
        copy_data_file(
            &current_dir.join("categories.json.bak"),
            &target.join("categories.json.bak"),
            true,
        )?;
        copy_data_file(
            &current_dir.join("notes.json.bak"),
            &target.join("notes.json.bak"),
            true,
        )?;
        copy_data_file(
            &current_dir.join("notes.json"),
            &target.join("notes.json"),
            true,
        )?;
    }

    let mut config = load_config(&app);
    let is_default = paths_refer_to_same_dir(&target, &default_dir);
    config.data_dir = if is_default {
        None
    } else {
        Some(target.to_string_lossy().to_string())
    };
    save_config(&app, &config)?;
    if let Ok(mut slot) = BODY_CACHE.lock() {
        *slot = None;
    }
    Ok(DataDirInfo {
        dir: target.to_string_lossy().to_string(),
        is_default,
        notice,
    })
}
