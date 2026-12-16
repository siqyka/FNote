use std::{fs, path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const HOTKEY_LABEL: &str = "Alt+Space";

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

/// Remembers why the global shortcut could not be registered, so the UI can
/// show a banner instead of failing silently.
struct HotkeyFailure(Mutex<Option<String>>);

fn toggle_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::ALT), Code::Space)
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

fn notes_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位数据目录: {err}"))?;
    Ok(dir.join("notes.json"))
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
fn hotkey_failure(state: State<'_, HotkeyFailure>) -> Option<String> {
    state.0.lock().ok().and_then(|guard| guard.clone())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if *shortcut == toggle_shortcut()
                        && event.state() == ShortcutState::Pressed
                    {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            load_notes,
            save_notes,
            hide_window,
            hotkey_failure
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            app.manage(HotkeyFailure(Mutex::new(None)));

            if let Err(err) = handle.global_shortcut().register(toggle_shortcut()) {
                let message = format!(
                    "全局热键 {HOTKEY_LABEL} 注册失败，可能已被其他程序占用（{err}）。请先关闭占用该热键的程序后重启 FNote，或使用托盘图标打开。"
                );
                eprintln!("{message}");
                if let Some(state) = handle.try_state::<HotkeyFailure>() {
                    if let Ok(mut slot) = state.0.lock() {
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
                .tooltip(format!("FNote · {HOTKEY_LABEL} 唤出"))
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
