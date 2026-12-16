use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::datadir::resolve_data_dir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Note {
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

/// Serializes note file access and data-directory switches.
pub(crate) static NOTES_LOCK: Mutex<()> = Mutex::new(());
/// Last known note bodies, used to skip rewriting unchanged TXT files.
pub(crate) static BODY_CACHE: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

fn notes_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(resolve_data_dir(app)?.join("notes.json"))
}

pub(crate) fn notes_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(resolve_data_dir(app)?.join("notes"))
}

pub(crate) fn note_txt_file(dir: &Path, id: &str) -> Result<PathBuf, String> {
    fn is_reserved_windows_name(id: &str) -> bool {
        let stem = id.split('.').next().unwrap_or(id).to_ascii_uppercase();
        matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (stem.len() == 4
                && (stem.starts_with("COM") || stem.starts_with("LPT"))
                && matches!(stem.as_bytes()[3], b'1'..=b'9'))
    }
    if id.is_empty()
        || id.chars().count() > 100
        || !id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
        || is_reserved_windows_name(id)
    {
        return Err(format!("无效的笔记 ID: {id}"));
    }
    Ok(dir.join(format!("{id}.txt")))
}

fn write_text_file(path: &Path, content: &str) -> Result<(), String> {
    let dir = path
        .parent()
        .ok_or_else(|| "无效的笔记正文路径".to_string())?;
    fs::create_dir_all(dir).map_err(|err| format!("创建笔记正文目录失败: {err}"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "无效的笔记正文文件名".to_string())?;
    let tmp = dir.join(format!("{file_name}.tmp"));
    fs::write(&tmp, content.as_bytes()).map_err(|err| format!("写入笔记正文失败: {err}"))?;
    fs::rename(&tmp, path).map_err(|err| format!("替换笔记正文失败: {err}"))?;
    Ok(())
}

pub(crate) fn read_metadata_notes(path: &Path) -> Result<Vec<Note>, String> {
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

#[tauri::command]
pub(crate) fn load_notes(app: AppHandle) -> Result<Vec<Note>, String> {
    let _guard = NOTES_LOCK
        .lock()
        .map_err(|_| "数据锁被占用，请稍后重试".to_string())?;
    let path = notes_file(&app)?;
    let dir = notes_dir(&app)?;
    let metadata = read_metadata_notes(&path)?;
    if !metadata.is_empty() {
        fs::create_dir_all(&dir).map_err(|err| format!("创建笔记正文目录失败: {err}"))?;
    }
    let mut notes = Vec::new();
    let mut cache = HashMap::new();
    let mut seen_ids = HashSet::new();
    for mut note in metadata {
        let txt = match note_txt_file(&dir, &note.id) {
            Ok(txt) => txt,
            Err(err) => {
                eprintln!("跳过无效笔记 ID: {err}");
                continue;
            }
        };
        if !seen_ids.insert(note.id.to_ascii_lowercase()) {
            eprintln!(
                "发现重复的笔记 ID（不区分大小写），已保留首条并忽略: {}",
                note.id
            );
            continue;
        }
        if txt.exists() {
            note.body = fs::read_to_string(&txt).unwrap_or_else(|err| {
                eprintln!("读取笔记正文失败 ({}): {err}", note.id);
                String::new()
            });
        } else if !note.body.is_empty() {
            // One-time migration from the old single-file (notes.json body) format.
            write_text_file(&txt, &note.body)?;
        }
        cache.insert(note.id.clone(), note.body.clone());
        notes.push(note);
    }
    if let Ok(mut slot) = BODY_CACHE.lock() {
        *slot = Some(cache);
    }
    warn_orphan_txt_files(&dir, &seen_ids);
    cleanup_legacy_txt_backups(&dir);
    Ok(notes)
}

fn cleanup_legacy_txt_backups(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let is_legacy_backup = path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.ends_with(".txt.bak"));
        if !is_legacy_backup || !path.is_file() {
            continue;
        }
        if let Err(err) = fs::remove_file(&path) {
            eprintln!("清理旧版笔记正文备份失败 ({}): {err}", path.display());
        }
    }
}

fn warn_orphan_txt_files(dir: &Path, known_ids: &HashSet<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let is_txt = path.extension().and_then(|ext| ext.to_str()) == Some("txt");
        if !is_txt || !path.is_file() {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };
        if !known_ids.contains(&stem.to_ascii_lowercase()) {
            eprintln!(
                "警告：发现没有对应笔记元数据的 TXT 文件: {}",
                path.file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default()
            );
        }
    }
}

#[tauri::command]
pub(crate) fn save_notes(app: AppHandle, notes: Vec<Note>) -> Result<(), String> {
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
            if let Ok(txt) = note_txt_file(&dir, &note.id) {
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
        let txt = note_txt_file(&dir, &note.id)?;
        let unchanged = cache
            .get(&note.id)
            .map(|previous| previous == &note.body)
            .unwrap_or(false)
            && txt.exists();
        if !unchanged {
            if let Err(err) = write_text_file(&txt, &note.body) {
                return Err(format!("保存笔记正文失败 ({}): {err}", note.id));
            }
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
        if let Ok(txt) = note_txt_file(&dir, &id) {
            for stale in [txt, dir.join(format!("{id}.txt.bak"))] {
                if let Err(err) = fs::remove_file(&stale) {
                    if err.kind() != std::io::ErrorKind::NotFound {
                        eprintln!("清理已删除笔记的正文文件失败 ({}): {err}", stale.display());
                    }
                }
            }
        }
    }

    write_metadata_notes(&path, &notes)?;
    Ok(())
}
