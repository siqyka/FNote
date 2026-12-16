use tauri::{
    AppHandle, Emitter, Manager, PhysicalSize, Size, State, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_global_shortcut::ShortcutState;

use crate::categories::{
    __cmd__load_categories, __cmd__save_categories, __tauri_command_name_load_categories,
    __tauri_command_name_save_categories, load_categories, save_categories,
};
use crate::config::{
    __cmd__set_view_mode, __cmd__set_window_size, __cmd__view_mode,
    __tauri_command_name_set_view_mode, __tauri_command_name_set_window_size,
    __tauri_command_name_view_mode, load_config, set_view_mode, set_window_size, view_mode,
};
use crate::datadir::{
    __cmd__data_dir_info, __cmd__set_data_dir, __tauri_command_name_data_dir_info,
    __tauri_command_name_set_data_dir, data_dir_info, set_data_dir,
};
use crate::hotkey::{
    __cmd__hotkey_state, __cmd__set_hotkey, __tauri_command_name_hotkey_state,
    __tauri_command_name_set_hotkey, HotkeyRuntime, hotkey_state, register_shortcut, set_hotkey,
};
use crate::notes::{
    __cmd__load_notes, __cmd__save_notes, __tauri_command_name_load_notes,
    __tauri_command_name_save_notes, load_notes, note_txt_path_for_id, save_notes,
};

struct PendingNewNote(std::sync::atomic::AtomicBool);

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        // Hide only when the window is visible and currently focused; if it
        // is visible but covered by another window, bring it to the front.
        let visible = window.is_visible().unwrap_or(false);
        let focused = window.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn confirm_quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn frontend_ready(app: AppHandle, state: State<'_, PendingNewNote>) -> Result<(), String> {
    if state.0.swap(false, std::sync::atomic::Ordering::SeqCst) {
        app.emit("new-note", ()).map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn note_txt_path(app: AppHandle, id: String) -> Result<String, String> {
    let path = note_txt_path_for_id(&app, &id)?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime = HotkeyRuntime::default();
    let handler_runtime = runtime.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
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
            set_hotkey,
            data_dir_info,
            set_data_dir,
            load_categories,
            save_categories,
            view_mode,
            set_view_mode,
            set_window_size,
            confirm_quit,
            frontend_ready,
            note_txt_path
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            app.manage(runtime.clone());
            app.manage(PendingNewNote(std::sync::atomic::AtomicBool::new(
                false,
            )));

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
                        if let Some(pending) = app.try_state::<PendingNewNote>() {
                            pending
                                .0
                                .store(true, std::sync::atomic::Ordering::SeqCst);
                        }
                        show_main_window(app);
                    }
                    "toggle" => toggle_main_window(app),
                    "quit" => {
                        let _ = app.emit("quit-requested", ());
                        let handle = app.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_secs(3));
                            handle.exit(0);
                        });
                    }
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

            if let (Some(width), Some(height)) = (config.window_width, config.window_height) {
                if (200..=10000).contains(&width) && (200..=10000).contains(&height) {
                    if let Some(window) = handle.get_webview_window("main") {
                        let _ =
                            window.set_size(Size::Physical(PhysicalSize::new(width, height)));
                    }
                }
            }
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
