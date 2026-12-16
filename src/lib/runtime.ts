import { invoke } from "@tauri-apps/api/core";

/**
 * When the UI is opened in a plain browser (`npm run dev` without Tauri) we
 * fall back to localStorage so the interface can still be previewed.
 */
export const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Shared wrapper around Tauri's `invoke` transport. */
export function invokeCommand<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return args === undefined
    ? invoke<T>(command)
    : invoke<T>(command, args);
}
