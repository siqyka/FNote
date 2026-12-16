import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { isTauriRuntime } from "../lib/runtime";

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (isTauriRuntime) {
    // The Windows clipboard can be briefly locked by another program, so retry
    // a few times. Do not fall back to navigator.clipboard inside the desktop
    // webview: it triggers WebView2's clipboard permission prompt.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await writeText(text);
        return true;
      } catch {
        if (attempt < 3) {
          await new Promise((resolve) =>
            window.setTimeout(resolve, 120 * (attempt + 1)),
          );
        }
      }
    }
    return false;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export async function readTextFromClipboard(): Promise<string> {
  if (isTauriRuntime) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await readText();
      } catch {
        if (attempt < 3) {
          await new Promise((resolve) =>
            window.setTimeout(resolve, 120 * (attempt + 1)),
          );
        }
      }
    }
    throw new Error("无法读取剪贴板");
  }
  if (navigator.clipboard?.readText) {
    return navigator.clipboard.readText();
  }
  return "";
}
