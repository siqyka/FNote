import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  hideMainWindow,
  isMainWindowMaximized,
  isMainWindowMinimized,
  onNewNote,
  onWindowResized,
  saveWindowSize,
} from "./runtime-api";

type ResizeDir =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

export const RESIZE_HANDLES: { dir: ResizeDir; className: string }[] = [
  { dir: "North", className: "resize-n" },
  { dir: "South", className: "resize-s" },
  { dir: "East", className: "resize-e" },
  { dir: "West", className: "resize-w" },
  { dir: "NorthEast", className: "resize-ne" },
  { dir: "NorthWest", className: "resize-nw" },
  { dir: "SouthEast", className: "resize-se" },
  { dir: "SouthWest", className: "resize-sw" },
];

export function useNewNoteListener(createNote: () => void) {
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void onNewNote(() => createNote()).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [createNote]);
}

type AppWindowDeps = {
  loaded: boolean;
  dataDirBusy: boolean;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  confirmDelete: boolean;
  setConfirmDelete: Dispatch<SetStateAction<boolean>>;
  recording: boolean;
  setRecording: Dispatch<SetStateAction<boolean>>;
  applyHotkey: (combo: string) => Promise<void>;
  createNote: () => void;
  shortcutFromEvent: (event: KeyboardEvent) => string | null;
};

export function useAppWindow({
  loaded,
  dataDirBusy,
  query,
  setQuery,
  confirmDelete,
  setConfirmDelete,
  recording,
  setRecording,
  applyHotkey,
  createNote,
  shortcutFromEvent,
}: AppWindowDeps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const ctxMenuOpenRef = useRef(false);

  const hide = useCallback(() => {
    void hideMainWindow();
  }, []);

  const handleCtxMenuOpenChange = useCallback((open: boolean) => {
    ctxMenuOpenRef.current = open;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!loaded) return;
      if (event.isComposing) return;
      if (dataDirBusy) return;
      if (event.repeat) return;
      if (recording) {
        if (event.key === "Escape") {
          event.preventDefault();
          setRecording(false);
          return;
        }
        const combo = shortcutFromEvent(event);
        if (!combo) return;
        event.preventDefault();
        event.stopPropagation();
        void applyHotkey(combo);
        return;
      }
      if (event.key === "Escape") {
        if (ctxMenuOpenRef.current) return;
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (confirmDelete) {
          setConfirmDelete(false);
          return;
        }
        if (query) {
          setQuery("");
          return;
        }
        void hideMainWindow();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        createNote();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    confirmDelete,
    dataDirBusy,
    query,
    createNote,
    recording,
    settingsOpen,
    applyHotkey,
    loaded,
  ]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (settingsRef.current?.contains(target)) return;
      if (settingsBtnRef.current?.contains(target)) return;
      setSettingsOpen(false);
      setRecording(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
  }, [settingsOpen]);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };
    document.addEventListener("contextmenu", onContextMenu, true);
    return () =>
      document.removeEventListener("contextmenu", onContextMenu, true);
  }, []);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    let timer: number | null = null;
    let pending: { width: number; height: number } | null = null;

    const flush = async () => {
      timer = null;
      if (disposed || !pending) return;
      const { width, height } = pending;
      pending = null;
      if (width < 200 || height < 200) return;
      try {
        const [maximized, minimized] = await Promise.all([
          isMainWindowMaximized(),
          isMainWindowMinimized(),
        ]);
        if (disposed || maximized || minimized) return;
        await saveWindowSize(width, height);
      } catch (err) {
        console.error("save_window_size failed", err);
      }
    };

    void onWindowResized((width, height) => {
      if (disposed) return;
      pending = { width, height };
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void flush();
      }, 300);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((err) => {
        console.error("listen window resized failed", err);
      });

    return () => {
      disposed = true;
      if (timer !== null) window.clearTimeout(timer);
      unlisten?.();
    };
  }, []);

  return {
    settingsOpen,
    setSettingsOpen,
    settingsRef,
    settingsBtnRef,
    searchRef,
    hide,
    handleCtxMenuOpenChange,
  };
}
