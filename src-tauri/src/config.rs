use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::datadir::default_data_dir;
use crate::hotkey::default_hotkey;

fn default_view_mode() -> String {
    "list".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct AppConfig {
    #[serde(default = "default_hotkey")]
    pub(crate) hotkey: String,
    #[serde(default)]
    pub(crate) data_dir: Option<String>,
    #[serde(default = "default_view_mode")]
    pub(crate) view_mode: String,
    #[serde(default)]
    pub(crate) window_width: Option<u32>,
    #[serde(default)]
    pub(crate) window_height: Option<u32>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            hotkey: default_hotkey(),
            data_dir: None,
            view_mode: default_view_mode(),
            window_width: None,
            window_height: None,
        }
    }
}

fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(default_data_dir(app)?.join("config.json"))
}

pub(crate) fn load_config(app: &AppHandle) -> AppConfig {
    let Ok(path) = config_file(app) else {
        return AppConfig::default();
    };
    if !path.exists() {
        return AppConfig::default();
    }
    let parsed = fs::read_to_string(&path)
        .map_err(|err| err.to_string())
        .and_then(|raw| serde_json::from_str::<AppConfig>(&raw).map_err(|err| err.to_string()));
    match parsed {
        Ok(config) => config,
        Err(err) => {
            let backup = path.with_file_name("config.json.corrupt");
            match fs::rename(&path, &backup) {
                Ok(()) => eprintln!(
                    "警告：配置文件损坏（{err}），已备份为 {}，按默认配置启动",
                    backup.display()
                ),
                Err(rename_err) => eprintln!(
                    "警告：配置文件损坏（{err}），备份为 {} 失败（{rename_err}），按默认配置启动",
                    backup.display()
                ),
            }
            AppConfig::default()
        }
    }
}

pub(crate) fn save_config(app: &AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = config_file(app)?;
    let dir = path
        .parent()
        .ok_or_else(|| "无效的配置文件路径".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("创建数据目录失败: {err}"))?;
    let json = serde_json::to_string_pretty(config).map_err(|err| err.to_string())?;
    let tmp = dir.join("config.json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|err| format!("写入配置失败: {err}"))?;
    fs::rename(&tmp, &path).map_err(|err| format!("保存配置失败: {err}"))?;
    Ok(())
}

#[tauri::command]
pub(crate) fn view_mode(app: AppHandle) -> String {
    if load_config(&app).view_mode == "category" {
        "category".to_string()
    } else {
        "list".to_string()
    }
}

#[tauri::command]
pub(crate) fn set_view_mode(app: AppHandle, mode: String) -> Result<String, String> {
    let normalized = if mode == "category" { "category" } else { "list" };
    let mut config = load_config(&app);
    config.view_mode = normalized.to_string();
    save_config(&app, &config)?;
    Ok(normalized.to_string())
}

#[tauri::command]
pub(crate) fn set_window_size(app: AppHandle, width: u32, height: u32) -> Result<(), String> {
    if !(200..=10000).contains(&width) || !(200..=10000).contains(&height) {
        return Ok(());
    }
    let mut config = load_config(&app);
    if config.window_width == Some(width) && config.window_height == Some(height) {
        return Ok(());
    }
    config.window_width = Some(width);
    config.window_height = Some(height);
    save_config(&app, &config)
}
