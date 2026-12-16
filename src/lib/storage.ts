import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { DataDirInfo, HotkeyState, Note } from "../types";

/**
 * When the UI is opened in a plain browser (`npm run dev` without Tauri) we
 * fall back to localStorage so the interface can still be previewed.
 */
const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const LOCAL_KEY = "fnote.notes";

/** Sample content for UI preview in a plain browser (`/?demo=1`). */
function demoNotes(): Note[] {
  const now = Date.now();
  const minute = 60_000;
  return [
    {
      id: "demo-welcome",
      title: "欢迎使用 FNote",
      body: "按 Alt + Space 随时呼出或隐藏窗口。\n所有内容都会自动保存在本机，不需要手动点保存。",
      pinned: true,
      created_at: now - 30 * minute,
      updated_at: now - 2 * minute,
    },
    {
      id: "demo-todo",
      title: "待办",
      body: "- 周五前整理会议纪要\n- 回复设计稿意见\n- 续订域名",
      pinned: false,
      created_at: now - 3 * 60 * minute,
      updated_at: now - 12 * minute,
    },
    {
      id: "demo-idea",
      title: "灵感碎片",
      body: "把便签做得像抽屉：需要时拉开，用完就收起。",
      pinned: false,
      created_at: now - 26 * 60 * minute,
      updated_at: now - 26 * 60 * minute,
    },
    {
      id: "demo-reading",
      title: "读书摘记",
      body: "“慢慢来，比较快。”——把复杂的事拆小，再一件件做完。",
      pinned: false,
      created_at: now - 3 * 24 * 60 * minute,
      updated_at: now - 3 * 24 * 60 * minute,
    },
  ];
}

export async function loadNotes(): Promise<Note[]> {
  if (isTauriRuntime) {
    return invoke<Note[]>("load_notes");
  }
  const raw = window.localStorage.getItem(LOCAL_KEY);
  if (!raw) {
    if (new URLSearchParams(window.location.search).has("demo")) {
      return demoNotes();
    }
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as Note[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveNotes(notes: Note[]): Promise<void> {
  if (isTauriRuntime) {
    await invoke<void>("save_notes", { notes });
    return;
  }
  window.localStorage.setItem(LOCAL_KEY, JSON.stringify(notes));
}

export async function getHotkeyState(): Promise<HotkeyState> {
  if (isTauriRuntime) {
    return invoke<HotkeyState>("hotkey_state");
  }
  const stored = window.localStorage.getItem("fnote.hotkey");
  return { hotkey: stored || "Alt+Space", error: null };
}

export async function setHotkey(hotkey: string): Promise<HotkeyState> {
  if (isTauriRuntime) {
    return invoke<HotkeyState>("set_hotkey", { hotkey });
  }
  window.localStorage.setItem("fnote.hotkey", hotkey);
  return { hotkey, error: null };
}

export async function hideMainWindow(): Promise<void> {
  if (isTauriRuntime) {
    await invoke("hide_window");
    return;
  }
  window.blur();
}

export async function getDataDirInfo(): Promise<DataDirInfo> {
  if (isTauriRuntime) {
    return invoke<DataDirInfo>("data_dir_info");
  }
  return { dir: "浏览器预览模式（localStorage）", is_default: true, notice: null };
}

export async function setDataDir(path: string | null): Promise<DataDirInfo> {
  if (!isTauriRuntime) {
    throw new Error("仅桌面版支持更改数据存放位置");
  }
  return invoke<DataDirInfo>("set_data_dir", { path });
}

export async function pickDataDir(defaultPath: string): Promise<string | null> {
  if (!isTauriRuntime) return null;
  const selected = await open({
    directory: true,
    multiple: false,
    title: "选择 FNote 数据存放位置",
    defaultPath: defaultPath || undefined,
  });
  return typeof selected === "string" ? selected : null;
}

export async function onNewNote(callback: () => void): Promise<() => void> {
  if (!isTauriRuntime) return () => {};
  return listen("new-note", callback);
}
