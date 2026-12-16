use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

fn default_hotkey() -> String {
    "Alt+Space".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Note {
    id: String,
    title: String,
    body: String,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    created_at: u64,
    #[serde(default)]
    updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AppConfig {
    #[serde(default = "default_hotkey")]
    hotkey: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            hotkey: default_hotkey(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
struct HotkeyState {
    hotkey: String,
    error: Option<String>,
}

#[derive(Clone)]
struct HotkeyRuntime {
    current: Arc<Mutex<Option<Shortcut>>>,
    configured: Arc<Mutex<String>>,
    failure: Arc<Mutex<Option<String>>>,
}

impl Default for HotkeyRuntime {
    fn default() -> Self {
        Self {
            current: Arc::new(Mutex::new(None)),
            configured: Arc::new(Mutex::new(default_hotkey())),
            failure: Arc::new(Mutex::new(None)),
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

fn data_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位数据目录: {err}"))?;
    Ok(dir.join(name))
}

fn notes_file(app: &AppHandle) -> Result<PathBuf, String> {
    data_file(app, "notes.json")
}

fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    data_file(app, "config.json")
}

fn load_config(app: &AppHandle) -> AppConfig {
    config_file(app)
        .ok()
        .filter(|path| path.exists())
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<AppConfig>(&raw).ok())
        .unwrap_or_default()
}

fn save_config(app: &AppHandle, config: &AppConfig) -> Result<(), String> {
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

fn register_shortcut(app: &AppHandle, hotkey: &str) -> Result<Shortcut, String> {
    let shortcut: Shortcut = hotkey
        .parse()
        .map_err(|_| format!("无法识别的热键格式: {hotkey}"))?;
    app.global_shortcut()
        .register(shortcut)
        .map_err(|err| err.to_string())?;
    Ok(shortcut)
}

fn current_hotkey_state(runtime: &HotkeyRuntime) -> HotkeyState {
    HotkeyState {
        hotkey: runtime
            .configured
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default(),
        error: runtime.failure.lock().ok().and_then(|guard| guard.clone()),
    }
}

#[tauri::command]
fn load_notes(app: AppHandle) -> Result<Vec<Note>, String> {
    let path = notes_file(&app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).map_err(|err| format!("读取笔记失败: {err}"))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<Note>>(&raw).map_err(|err| format!("解析笔记失败: {err}"))
}

#[tauri::command]
fn save_notes(app: AppHandle, notes: Vec<Note>) -> Result<(), String> {
    let path = notes_file(&app)?;
    let dir = path
        .parent()
        .ok_or_else(|| "无效的笔记文件路径".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("创建数据目录失败: {err}"))?;

    // Keep a single backup of the previous version before replacing it.
    if path.exists() {
        let backup = dir.join("notes.json.bak");
        let _ = fs::copy(&path, &backup);
    }

    let json = serde_json::to_string_pretty(&notes).map_err(|err| err.to_string())?;
    let tmp = dir.join("notes.json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|err| format!("写入临时文件失败: {err}"))?;
    fs::rename(&tmp, &path).map_err(|err| format!("替换笔记文件失败: {err}"))?;
    Ok(())
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn hotkey_state(state: State<'_, HotkeyRuntime>) -> HotkeyState {
    current_hotkey_state(&state)
}

#[tauri::command]
fn set_hotkey(
    app: AppHandle,
    state: State<'_, HotkeyRuntime>,
    hotkey: String,
) -> Result<HotkeyState, String> {
    let trimmed = hotkey.trim().to_string();
    let previous = state.current.lock().ok().and_then(|guard| *guard);
    let previous_configured = state
        .configured
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_default();

    if let Some(prev) = previous {
        let _ = app.global_shortcut().unregister(prev);
    }

    match register_shortcut(&app, &trimmed) {
        Ok(shortcut) => {
            let canonical = shortcut.into_string();
            if let Err(err) = save_config(
                &app,
                &AppConfig {
                    hotkey: canonical.clone(),
                },
            ) {
                let _ = app.global_shortcut().unregister(shortcut);
                if let Some(prev) = previous {
                    let _ = app.global_shortcut().register(prev);
                }
                return Err(format!("保存热键配置失败: {err}"));
            }

            if let Ok(mut slot) = state.current.lock() {
                *slot = Some(shortcut);
            }
            if let Ok(mut slot) = state.configured.lock() {
                *slot = canonical.clone();
            }
            if let Ok(mut slot) = state.failure.lock() {
                *slot = None;
            }
            Ok(HotkeyState {
                hotkey: canonical,
                error: None,
            })
        }
        Err(err) => {
            if let Some(prev) = previous {
                let _ = app.global_shortcut().register(prev);
                if let Ok(mut slot) = state.current.lock() {
                    *slot = Some(prev);
                }
            }
            if let Ok(mut slot) = state.configured.lock() {
                *slot = previous_configured;
            }
            let message = format!("注册热键失败：可能已被其他程序占用（{err}）");
            if let Ok(mut slot) = state.failure.lock() {
                *slot = Some(message.clone());
            }
            Err(message)
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime = HotkeyRuntime::default();
    let handler_runtime = runtime.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let active = handler_runtime
                        .current
                        .lock()
                        .ok()
                        .and_then(|guard| *guard);
                    if active == Some(*shortcut) {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            load_notes,
            save_notes,
            hide_window,
            hotkey_state,
            set_hotkey
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            app.manage(runtime.clone());

            let config = load_config(&handle);
            if let Ok(mut slot) = runtime.configured.lock() {
                *slot = config.hotkey.clone();
            }
            match register_shortcut(&handle, &config.hotkey) {
                Ok(shortcut) => {
                    if let Ok(mut slot) = runtime.current.lock() {
                        *slot = Some(shortcut);
                    }
                }
                Err(err) => {
                    let message = format!(
                        "全局热键 {} 注册失败，可能已被其他程序占用（{err}）。请点击右上角设置更换热键，或使用托盘图标打开。",
                        config.hotkey
                    );
                    eprintln!("{message}");
                    if let Ok(mut slot) = runtime.failure.lock() {
                        *slot = Some(message);
                    }
                }
            }

            let new_item =
                MenuItem::with_id(&handle, "new", "新建笔记", true, None::<&str>)?;
            let toggle_item =
                MenuItem::with_id(&handle, "toggle", "显示 / 隐藏", true, None::<&str>)?;
            let quit_item =
                MenuItem::with_id(&handle, "quit", "退出 FNote", true, None::<&str>)?;
            let menu =
                Menu::with_items(&handle, &[&new_item, &toggle_item, &quit_item])?;

            TrayIconBuilder::with_id("fnote-tray")
                .icon(
                    app.default_window_icon()
                        .ok_or("missing window icon")?
                        .clone(),
                )
                .tooltip("FNote")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "new" => {
                        show_main_window(app);
                        let _ = app.emit("new-note", ());
                    }
                    "toggle" => toggle_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            show_main_window(&handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window only hides it so the global hotkey keeps working.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running FNote");
}
