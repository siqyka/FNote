import { listen } from "@tauri-apps/api/event";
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
