use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::config::{load_config, save_config};

pub(crate) fn default_hotkey() -> String {
    "Alt+Space".to_string()
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct HotkeyState {
    hotkey: String,
    error: Option<String>,
}

#[derive(Clone)]
pub(crate) struct HotkeyRuntime {
    pub(crate) current: Arc<Mutex<Option<Shortcut>>>,
    pub(crate) configured: Arc<Mutex<String>>,
    pub(crate) failure: Arc<Mutex<Option<String>>>,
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

pub(crate) fn register_shortcut(app: &AppHandle, hotkey: &str) -> Result<Shortcut, String> {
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
pub(crate) fn hotkey_state(state: State<'_, HotkeyRuntime>) -> HotkeyState {
    current_hotkey_state(&state)
}

#[tauri::command]
pub(crate) fn set_hotkey(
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
            let mut config = load_config(&app);
            config.hotkey = canonical.clone();
            if let Err(err) = save_config(&app, &config) {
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
        Err(err) => Err(record_hotkey_failure(
            &app,
            &state,
            previous,
            previous_configured,
            err,
        )),
    }
}

fn restore_previous_hotkey(
    app: &AppHandle,
    state: &HotkeyRuntime,
    previous: Option<Shortcut>,
) -> bool {
    let Some(prev) = previous else {
        return true;
    };
    match app.global_shortcut().register(prev) {
        Ok(()) => {
            if let Ok(mut slot) = state.current.lock() {
                *slot = Some(prev);
            }
            true
        }
        Err(err) => {
            if let Ok(mut slot) = state.current.lock() {
                *slot = None;
            }
            eprintln!("原热键恢复失败（{err}），请重新设置");
            false
        }
    }
}

fn record_hotkey_failure(
    app: &AppHandle,
    state: &HotkeyRuntime,
    previous: Option<Shortcut>,
    previous_configured: String,
    err: String,
) -> String {
    let restored = restore_previous_hotkey(app, state, previous);
    if let Ok(mut slot) = state.configured.lock() {
        *slot = previous_configured;
    }
    let suffix = if restored {
        ""
    } else {
        "；原热键恢复失败，请重新设置"
    };
    let message = format!("注册热键失败：可能已被其他程序占用（{err}{suffix}）");
    if let Ok(mut slot) = state.failure.lock() {
        *slot = Some(message.clone());
    }
    message
}
