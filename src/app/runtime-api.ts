import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invokeCommand, isTauriRuntime } from "../lib/runtime";

export async function hideMainWindow(): Promise<void> {
  if (isTauriRuntime) {
    await invokeCommand<void>("hide_window");
    return;
  }
  window.blur();
}

export async function onNewNote(callback: () => void): Promise<() => void> {
  if (!isTauriRuntime) return () => {};
  return listen("new-note", callback);
}

export async function frontendReady(): Promise<void> {
  if (!isTauriRuntime) return;
  await invokeCommand<void>("frontend_ready");
}

export async function confirmQuit(): Promise<void> {
  await invokeCommand<void>("confirm_quit");
}

export async function onWindowResized(
  callback: (width: number, height: number) => void,
): Promise<() => void> {
  if (!isTauriRuntime) return () => {};
  return getCurrentWindow().onResized(({ payload }) => {
    callback(payload.width, payload.height);
  });
}

export async function saveWindowSize(
  width: number,
  height: number,
): Promise<void> {
  if (!isTauriRuntime) return;
  await invokeCommand<void>("set_window_size", { width, height });
}

export async function isMainWindowMaximized(): Promise<boolean> {
  if (!isTauriRuntime) return false;
  return getCurrentWindow().isMaximized();
}

export async function isMainWindowMinimized(): Promise<boolean> {
  if (!isTauriRuntime) return false;
  return getCurrentWindow().isMinimized();
}
