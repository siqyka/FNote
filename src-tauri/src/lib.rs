use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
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
    #[serde(default)]
    body: String,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    created_at: u64,
    #[serde(default)]
    updated_at: u64,
    #[serde(default)]
    category_id: Option<String>,
    #[serde(default)]
    order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct NoteMeta {
    id: String,
    title: String,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    created_at: u64,
    #[serde(default)]
    updated_at: u64,
    #[serde(default)]
    category_id: Option<String>,
    #[serde(default)]
    order: i64,
}

impl From<&Note> for NoteMeta {
    fn from(note: &Note) -> Self {
        Self {
            id: note.id.clone(),
            title: note.title.clone(),
            pinned: note.pinned,
            created_at: note.created_at,
            updated_at: note.updated_at,
            category_id: note.category_id.clone(),
            order: note.order,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Category {
    id: String,
    name: String,
    #[serde(default)]
    order: i64,
}

fn default_view_mode() -> String {
    "list".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AppConfig {
    #[serde(default = "default_hotkey")]
    hotkey: String,
    #[serde(default)]
    data_dir: Option<String>,
    #[serde(default = "default_view_mode")]
    view_mode: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            hotkey: default_hotkey(),
            data_dir: None,
            view_mode: default_view_mode(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
struct HotkeyState {
    hotkey: String,
    error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct DataDirInfo {
    dir: String,
    is_default: bool,
    notice: Option<String>,
}

/// Serializes note file access and data-directory switches.
static NOTES_LOCK: Mutex<()> = Mutex::new(());
/// Last known note bodies, used to skip rewriting unchanged TXT files.
static BODY_CACHE: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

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

fn default_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app
        .path()
        .data_dir()
        .map(|dir| dir.join("fnote"))
        .map_err(|err| format!("无法定位数据目录: {err}"))
}

/// Earlier builds stored notes and config under `%APPDATA%\com.siqyka.fnote`.
/// Copy them into the new `%APPDATA%\fnote` folder once, without overwriting
/// anything the user already has there.
fn migrate_legacy_data(app: &AppHandle) {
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
    let _ = fs::create_dir_all(&new_dir);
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
            let _ = fs::copy(&from, &to);
        }
    }
    let old_notes = old_dir.join("notes");
    let new_notes = new_dir.join("notes");
    if old_notes.exists() && !new_notes.exists() {
        let _ = copy_dir_files(&old_notes, &new_notes, false);
    }
}

fn resolve_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let config = load_config(app);
    match config.data_dir {
        Some(dir) if !dir.trim().is_empty() => Ok(PathBuf::from(dir.trim())),
        _ => default_data_dir(app),
    }
}

fn notes_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(resolve_data_dir(app)?.join("notes.json"))
}

fn notes_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(resolve_data_dir(app)?.join("notes"))
}

fn categories_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(resolve_data_dir(app)?.join("categories.json"))
}

fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(default_data_dir(app)?.join("config.json"))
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

fn note_txt_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty()
        || !id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err(format!("无效的笔记 ID: {id}"));
    }
    Ok(dir.join(format!("{id}.txt")))
}

fn write_text_file(path: &Path, content: &str, backup: bool) -> Result<(), String> {
    let dir = path
        .parent()
        .ok_or_else(|| "无效的笔记正文路径".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("创建笔记正文目录失败: {err}"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "无效的笔记正文文件名".to_string())?;
    if backup && path.exists() {
        let _ = fs::copy(path, dir.join(format!("{file_name}.bak")));
    }
    let tmp = dir.join(format!("{file_name}.tmp"));
    fs::write(&tmp, content.as_bytes()).map_err(|err| format!("写入笔记正文失败: {err}"))?;
    fs::rename(&tmp, path).map_err(|err| format!("替换笔记正文失败: {err}"))?;
    Ok(())
}

fn read_metadata_notes(path: &Path) -> Result<Vec<Note>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(path).map_err(|err| format!("读取笔记失败: {err}"))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<Note>>(&raw).map_err(|err| format!("解析笔记失败: {err}"))
}

fn write_metadata_notes(path: &Path, notes: &[Note]) -> Result<(), String> {
    let dir = path
        .parent()
        .ok_or_else(|| "无效的笔记文件路径".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("创建数据目录失败: {err}"))?;
    if path.exists() {
        let _ = fs::copy(path, dir.join("notes.json.bak"));
    }
    let metas: Vec<NoteMeta> = notes.iter().map(NoteMeta::from).collect();
    let json = serde_json::to_string_pretty(&metas).map_err(|err| err.to_string())?;
    let tmp = dir.join("notes.json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|err| format!("写入临时文件失败: {err}"))?;
    fs::rename(&tmp, path).map_err(|err| format!("替换笔记文件失败: {err}"))?;
    Ok(())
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
fn load_notes(app: AppHandle) -> Result<Vec<Note>, String> {
    let _guard = NOTES_LOCK
        .lock()
        .map_err(|_| "数据锁被占用，请稍后重试".to_string())?;
    let path = notes_file(&app)?;
    let dir = notes_dir(&app)?;
    let mut notes = read_metadata_notes(&path)?;
    if !notes.is_empty() {
        fs::create_dir_all(&dir).map_err(|err| format!("创建笔记正文目录失败: {err}"))?;
    }
    let mut cache = HashMap::new();
    for note in notes.iter_mut() {
        let txt = note_txt_path(&dir, &note.id)?;
        if txt.exists() {
            note.body = fs::read_to_string(&txt)
                .map_err(|err| format!("读取笔记正文失败 ({}): {err}", note.id))?;
        } else {
            // One-time migration from the old single-file (notes.json body) format.
            write_text_file(&txt, &note.body, false)?;
        }
        cache.insert(note.id.clone(), note.body.clone());
    }
    if let Ok(mut slot) = BODY_CACHE.lock() {
        *slot = Some(cache);
    }
    Ok(notes)
}

#[tauri::command]
fn save_notes(app: AppHandle, notes: Vec<Note>) -> Result<(), String> {
    let _guard = NOTES_LOCK
        .lock()
        .map_err(|_| "数据锁被占用，请稍后重试".to_string())?;
    let path = notes_file(&app)?;
    let dir = notes_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|err| format!("创建笔记正文目录失败: {err}"))?;

    let mut cache_slot = BODY_CACHE
        .lock()
        .map_err(|_| "笔记缓存被占用，请稍后重试".to_string())?;
    if cache_slot.is_none() {
        // Rebuild the cache from disk if load_notes has not run yet.
        let existing = read_metadata_notes(&path).unwrap_or_default();
        let mut map = HashMap::new();
        for note in existing {
            if let Ok(txt) = note_txt_path(&dir, &note.id) {
                let body = if txt.exists() {
                    fs::read_to_string(&txt).unwrap_or(note.body)
                } else {
                    note.body
                };
                map.insert(note.id, body);
            }
        }
        *cache_slot = Some(map);
    }
    let cache = cache_slot
        .as_mut()
        .ok_or_else(|| "笔记缓存不可用".to_string())?;
    for note in &notes {
        let txt = note_txt_path(&dir, &note.id)?;
        let unchanged = cache
            .get(&note.id)
            .map(|previous| previous == &note.body)
            .unwrap_or(false)
            && txt.exists();
        if !unchanged {
            write_text_file(&txt, &note.body, txt.exists())?;
            cache.insert(note.id.clone(), note.body.clone());
        }
    }

    // Remove TXT files of notes that were deleted.
    let current_ids: HashSet<&str> = notes.iter().map(|note| note.id.as_str()).collect();
    let stale_ids: Vec<String> = cache
        .keys()
        .filter(|id| !current_ids.contains(id.as_str()))
        .cloned()
        .collect();
    for id in stale_ids {
        cache.remove(&id);
        if let Ok(txt) = note_txt_path(&dir, &id) {
            let _ = fs::remove_file(&txt);
            let _ = fs::remove_file(dir.join(format!("{id}.txt.bak")));
        }
    }

    write_metadata_notes(&path, &notes)?;
    Ok(())
}

#[tauri::command]
fn load_categories(app: AppHandle) -> Result<Vec<Category>, String> {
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
fn save_categories(app: AppHandle, categories: Vec<Category>) -> Result<(), String> {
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

#[tauri::command]
fn view_mode(app: AppHandle) -> String {
    if load_config(&app).view_mode == "category" {
        "category".to_string()
    } else {
        "list".to_string()
    }
}

#[tauri::command]
fn set_view_mode(app: AppHandle, mode: String) -> Result<String, String> {
    let normalized = if mode == "category" { "category" } else { "list" };
    let mut config = load_config(&app);
    config.view_mode = normalized.to_string();
    save_config(&app, &config)?;
    Ok(normalized.to_string())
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
fn hotkey_state(state: State<'_, HotkeyRuntime>) -> HotkeyState {
    current_hotkey_state(&state)
}

#[tauri::command]
fn data_dir_info(app: AppHandle) -> Result<DataDirInfo, String> {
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
fn set_data_dir(app: AppHandle, path: Option<String>) -> Result<DataDirInfo, String> {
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
            is_default: target == default_dir,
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
    let is_default = target == default_dir;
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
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
            set_hotkey,
            data_dir_info,
            set_data_dir,
            load_categories,
            save_categories,
            view_mode,
            set_view_mode,
            confirm_quit
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            app.manage(runtime.clone());

            migrate_legacy_data(&handle);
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
