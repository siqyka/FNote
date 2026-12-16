use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::datadir::resolve_data_dir;
use crate::notes::NOTES_LOCK;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Category {
    id: String,
    name: String,
    #[serde(default)]
    order: i64,
}

fn categories_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(resolve_data_dir(app)?.join("categories.json"))
}

#[tauri::command]
pub(crate) fn load_categories(app: AppHandle) -> Result<Vec<Category>, String> {
    let _guard = NOTES_LOCK
        .lock()
        .map_err(|_| "数据锁被占用，请稍后重试".to_string())?;
    let path = categories_file(&app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).map_err(|err| format!("读取分类失败: {err}"))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<Category>>(&raw).map_err(|err| format!("解析分类失败: {err}"))
}

#[tauri::command]
pub(crate) fn save_categories(app: AppHandle, categories: Vec<Category>) -> Result<(), String> {
    let _guard = NOTES_LOCK
        .lock()
        .map_err(|_| "数据锁被占用，请稍后重试".to_string())?;
    let path = categories_file(&app)?;
    let dir = path
        .parent()
        .ok_or_else(|| "无效的分类文件路径".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("创建数据目录失败: {err}"))?;
    if path.exists() {
        let _ = fs::copy(&path, dir.join("categories.json.bak"));
    }
    let json = serde_json::to_string_pretty(&categories).map_err(|err| err.to_string())?;
    let tmp = dir.join("categories.json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|err| format!("写入临时文件失败: {err}"))?;
    fs::rename(&tmp, &path).map_err(|err| format!("替换分类文件失败: {err}"))?;
    Ok(())
}
