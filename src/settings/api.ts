import { open } from "@tauri-apps/plugin-dialog";
import { invokeCommand, isTauriRuntime } from "../lib/runtime";
import type { DataDirInfo, HotkeyState, ViewMode } from "./types";

const LOCAL_VIEW_MODE_KEY = "fnote.viewmode";

export async function getViewMode(): Promise<ViewMode> {
  if (isTauriRuntime) {
    const mode = await invokeCommand<string>("view_mode");
    return mode === "category" ? "category" : "list";
  }
  return window.localStorage.getItem(LOCAL_VIEW_MODE_KEY) === "category"
    ? "category"
    : "list";
}

export async function setViewMode(mode: ViewMode): Promise<ViewMode> {
  if (isTauriRuntime) {
    const saved = await invokeCommand<string>("set_view_mode", { mode });
    return saved === "category" ? "category" : "list";
  }
  window.localStorage.setItem(LOCAL_VIEW_MODE_KEY, mode);
  return mode;
}

export async function getHotkeyState(): Promise<HotkeyState> {
  if (isTauriRuntime) {
    return invokeCommand<HotkeyState>("hotkey_state");
  }
  const stored = window.localStorage.getItem("fnote.hotkey");
  return { hotkey: stored || "Alt+Space", error: null };
}

export async function setHotkey(hotkey: string): Promise<HotkeyState> {
  if (isTauriRuntime) {
    return invokeCommand<HotkeyState>("set_hotkey", { hotkey });
  }
  window.localStorage.setItem("fnote.hotkey", hotkey);
  return { hotkey, error: null };
}

export async function getDataDirInfo(): Promise<DataDirInfo> {
  if (isTauriRuntime) {
    return invokeCommand<DataDirInfo>("data_dir_info");
  }
  return { dir: "浏览器预览模式（localStorage）", is_default: true, notice: null };
}

export async function setDataDir(path: string | null): Promise<DataDirInfo> {
  if (!isTauriRuntime) {
    throw new Error("仅桌面版支持更改数据存放位置");
  }
  return invokeCommand<DataDirInfo>("set_data_dir", { path });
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
