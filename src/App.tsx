import "./base.css";
import "./shell.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirmQuit, frontendReady, hideMainWindow, onNewNote } from "./app/runtime-api";
import CategoryTree from "./categories/CategoryTree";
import { loadCategories, saveCategories } from "./categories/api";
import type { Category, NoteClipboard, NoteMoveTarget } from "./categories/types";
import { copyTextToClipboard } from "./clipboard/api";
import {
  AlertIcon,
  Logo,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  XIcon,
} from "./icons";
import { loadNotes, noteTxtPath, saveNotes } from "./notes/api";
import { NoteEditor } from "./notes/NoteEditor";
import { NotesList } from "./notes/NotesList";
import type { Note } from "./notes/types";
import { getDataDirInfo, getHotkeyState, getViewMode, pickDataDir, setDataDir as setDataDirConfig, setHotkey, setViewMode as saveViewMode } from "./settings/api";
import { formatHotkey, shortcutFromEvent } from "./settings/hotkey";
import { SettingsPanel } from "./settings/SettingsPanel";
import type { DataDirInfo, ViewMode } from "./settings/types";

type Filter = "all" | "pinned";
type SaveState = "idle" | "saving" | "saved" | "error";
const SAVE_RETRY_DELAY_MS = 1500;
const SAVE_MAX_RETRIES = 3;
type ResizeDir =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

const RESIZE_HANDLES: { dir: ResizeDir; className: string }[] = [
  { dir: "North", className: "resize-n" },
  { dir: "South", className: "resize-s" },
  { dir: "East", className: "resize-e" },
  { dir: "West", className: "resize-w" },
  { dir: "NorthEast", className: "resize-ne" },
  { dir: "NorthWest", className: "resize-nw" },
  { dir: "SouthEast", className: "resize-se" },
  { dir: "SouthWest", className: "resize-sw" },
];

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function sortNotes(list: Note[]): Note[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updated_at - a.updated_at;
  });
}

function sortCategories(list: Category[]): Category[] {
  return [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [hotkey, setHotkeyValue] = useState("Alt+Space");
  const [hotkeyError, setHotkeyError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dataDir, setDataDir] = useState("");
  const [dataDirIsDefault, setDataDirIsDefault] = useState(true);
  const [dataDirError, setDataDirError] = useState<string | null>(null);
  const [dataDirNotice, setDataDirNotice] = useState<string | null>(null);
  const [dataDirBusy, setDataDirBusy] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [viewMode, setViewModeState] = useState<ViewMode>("list");
  const [clipboard, setClipboard] = useState<NoteClipboard | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const titleRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const switchingRef = useRef(false);
  const skipPersist = useRef(false);
  const skipCategoriesPersist = useRef(false);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const categoriesChain = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);
  const viewModeRequestRef = useRef(0);
  const confirmedViewModeRef = useRef<ViewMode>("list");
  const ctxMenuOpenRef = useRef(false);
  const retryRef = useRef<{
    timer: number | null;
    count: number;
    notes: Note[] | null;
    version: number;
  }>({ timer: null, count: 0, notes: null, version: 0 });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedNotes, hotkeyInfo, dirInfo, loadedCategories, mode] =
          await Promise.all([
          loadNotes(),
          getHotkeyState(),
          getDataDirInfo(),
          loadCategories(),
          getViewMode(),
        ]);
        if (cancelled) return;
        const sorted = sortNotes(loadedNotes);
        skipPersist.current = true;
        skipCategoriesPersist.current = true;
        setNotes(sorted);
        setCategories(sortCategories(loadedCategories));
        setSelectedId(sorted[0]?.id ?? null);
        setHotkeyValue(hotkeyInfo.hotkey);
        setHotkeyError(hotkeyInfo.error);
        setDataDir(dirInfo.dir);
        setDataDirIsDefault(dirInfo.is_default);
        setViewModeState(mode);
        confirmedViewModeRef.current = mode;
        setSaveState("saved");
        setLoaded(true);
        void frontendReady().catch((err) => {
          console.error("frontend_ready failed", err);
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(String(err));
        setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const scheduleSaveRetry = useCallback(function scheduleSaveRetry(
    snapshot: Note[],
    version: number,
  ): void {
    const retry = retryRef.current;
    if (retry.version !== version || switchingRef.current === true) return;
    retry.notes = snapshot;
    if (retry.timer !== null || retry.count >= SAVE_MAX_RETRIES) return;
    retry.count += 1;
    retry.timer = window.setTimeout(() => {
      retry.timer = null;
      if (
        retry.version !== version ||
        retry.notes !== snapshot ||
        switchingRef.current === true
      ) {
        return;
      }
      saveChain.current = saveChain.current
        .catch(() => undefined)
        .then(() => saveNotes(snapshot))
        .then(() => {
          if (retry.version !== version) return;
          retry.count = 0;
          retry.notes = null;
          if (pendingSaves.current === 0) setSaveState("saved");
        })
        .catch((err) => {
          if (retry.version !== version) return;
          console.error("save_notes retry failed", err);
          setSaveState("error");
          scheduleSaveRetry(snapshot, version);
        });
    }, SAVE_RETRY_DELAY_MS);
  }, []);

  const persist = useCallback(
    (next: Note[]) => {
      if (switchingRef.current === true) return;
      const retry = retryRef.current;
      if (retry.timer !== null) {
        window.clearTimeout(retry.timer);
        retry.timer = null;
      }
      retry.count = 0;
      retry.notes = null;
      retry.version += 1;
      const version = retry.version;
      pendingSaves.current += 1;
      setSaveState("saving");
      saveChain.current = saveChain.current
        .catch(() => undefined)
        .then(() => saveNotes(next))
        .then(() => {
          pendingSaves.current -= 1;
          if (retry.version !== version) return;
          retry.count = 0;
          retry.notes = null;
          if (pendingSaves.current === 0) setSaveState("saved");
        })
        .catch((err) => {
          pendingSaves.current -= 1;
          console.error("save_notes failed", err);
          if (retry.version !== version) return;
          setSaveState("error");
          scheduleSaveRetry(next, version);
        });
    },
    [scheduleSaveRetry],
  );

  useEffect(
    () => () => {
      if (retryRef.current.timer !== null) {
        window.clearTimeout(retryRef.current.timer);
        retryRef.current.timer = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (!loaded || loadError) return;
    if (skipPersist.current) {
      skipPersist.current = false;
      return;
    }
    persist(notes);
  }, [notes, loaded, loadError, persist]);

  useEffect(() => {
    if (switchingRef.current === true) return;
    if (!loaded || loadError) return;
    if (skipCategoriesPersist.current) {
      skipCategoriesPersist.current = false;
      return;
    }
    categoriesChain.current = categoriesChain.current
      .catch(() => undefined)
      .then(() => saveCategories(categories))
      .catch((err) => {
        console.error("save_categories failed", err);
        setToast("分类保存失败");
      });
  }, [categories, loaded, loadError]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const createNote = useCallback((categoryId: string | null = null) => {
    const now = Date.now();
    const id = newId();
    setNotes((prev) => {
      let maxOrder = -1;
      for (const item of prev) {
        if (
          (item.category_id ?? null) === categoryId &&
          (item.order ?? 0) > maxOrder
        ) {
          maxOrder = item.order ?? 0;
        }
      }
      const note: Note = {
        id,
        title: "",
        body: "",
        pinned: false,
        created_at: now,
        updated_at: now,
        category_id: categoryId,
        order: maxOrder + 1,
      };
      return [note, ...prev];
    });
    setFilter("all");
    setQuery("");
    setSelectedId(id);
    setConfirmDelete(false);
    requestAnimationFrame(() => titleRef.current?.focus());
  }, []);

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

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void listen("quit-requested", async () => {
      await saveChain.current.catch(() => undefined);
      try {
        await confirmQuit();
      } catch (err) {
        console.error("confirm_quit failed", err);
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((err) => {
        console.error("listen quit-requested failed", err);
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortNotes(notes).filter((note) => {
      if (filter === "pinned" && !note.pinned) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.body.toLowerCase().includes(q)
      );
    });
  }, [notes, query, filter]);

  const selected = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId],
  );

  useEffect(() => {
    if (!loaded) return;
    if (selectedId && notes.some((note) => note.id === selectedId)) return;
    setSelectedId(visibleNotes[0]?.id ?? null);
  }, [notes, visibleNotes, selectedId, loaded]);

  const updateSelected = useCallback(
    (patch: Partial<Pick<Note, "title" | "body" | "pinned">>) => {
      setNotes((prev) =>
        prev.map((note) =>
          note.id === selectedId
            ? { ...note, ...patch, updated_at: Date.now() }
            : note,
        ),
      );
    },
    [selectedId],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const target = selectedId;
    setNotes((prev) => prev.filter((note) => note.id !== target));
    setSelectedId(null);
    setConfirmDelete(false);
  }, [selectedId]);

  const hide = useCallback(() => {
    void hideMainWindow();
  }, []);

  const handleCtxMenuOpenChange = useCallback((open: boolean) => {
    ctxMenuOpenRef.current = open;
  }, []);

  const applyHotkey = useCallback(async (combo: string) => {
    try {
      const result = await setHotkey(combo);
      setHotkeyValue(result.hotkey);
      setHotkeyError(result.error);
    } catch (err) {
      setHotkeyError(String(err));
    } finally {
      setRecording(false);
    }
  }, []);

  const applyDataDir = useCallback(async (path: string | null) => {
    switchingRef.current = true;
    const retry = retryRef.current;
    if (retry.timer !== null) {
      window.clearTimeout(retry.timer);
      retry.timer = null;
    }
    retry.count = 0;
    retry.notes = null;
    setDataDirError(null);
    setDataDirNotice(null);
    setDataDirBusy(true);
    let info: DataDirInfo | null = null;
    try {
      await Promise.all([
        saveChain.current.catch(() => undefined),
        categoriesChain.current.catch(() => undefined),
      ]);
      info = await setDataDirConfig(path);
      setDataDir(info.dir);
      setDataDirIsDefault(info.is_default);
      setDataDirNotice(info.notice ?? null);
      const [freshNotes, freshCategories] = await Promise.all([
        loadNotes(),
        loadCategories(),
      ]);
      skipPersist.current = true;
      skipCategoriesPersist.current = true;
      const fresh = sortNotes(freshNotes);
      setNotes(fresh);
      setCategories(sortCategories(freshCategories));
      setSelectedId(fresh[0]?.id ?? null);
      setConfirmDelete(false);
      setSaveState("saved");
    } catch (err) {
      if (info !== null) {
        skipPersist.current = true;
        skipCategoriesPersist.current = true;
        setDataDir(info.dir);
        setDataDirIsDefault(info.is_default);
        setNotes([]);
        setCategories([]);
        setSelectedId(null);
        setDataDirError(
          `目录已切换但笔记加载失败，请检查目标文件夹：${String(err)}`,
        );
      } else {
        setDataDirError(String(err));
      }
    } finally {
      switchingRef.current = false;
      setDataDirBusy(false);
    }
  }, []);

  const chooseDataDir = useCallback(async () => {
    setDataDirError(null);
    setDataDirNotice(null);
    try {
      const picked = await pickDataDir(dataDir);
      if (picked) await applyDataDir(picked);
    } catch (err) {
      setDataDirError(String(err));
    }
  }, [applyDataDir, dataDir]);

  const changeViewMode = useCallback(async (next: ViewMode) => {
    const requestId = ++viewModeRequestRef.current;
    setViewModeState(next);
    try {
      const saved = await saveViewMode(next);
      if (requestId !== viewModeRequestRef.current) return;
      confirmedViewModeRef.current = saved;
      setViewModeState(saved);
    } catch (err) {
      console.error("set_view_mode failed", err);
      if (requestId !== viewModeRequestRef.current) return;
      setViewModeState(confirmedViewModeRef.current);
      setToast("保存侧栏模式失败");
    }
  }, []);

  const categoryLabelOf = useCallback(
    (note: Note): string => {
      if (!note.category_id) return "未分类";
      return (
        categories.find((category) => category.id === note.category_id)?.name ??
        "未分类"
      );
    },
    [categories],
  );

  const createCategory = useCallback((): { id: string; name: string } => {
    const id = newId();
    const names = new Set(categories.map((category) => category.name));
    let name = "新分类";
    let suffix = 2;
    while (names.has(name) || name === "置顶") {
      name = `新分类 ${suffix}`;
      suffix += 1;
    }
    const order =
      categories.reduce(
        (max, category) => Math.max(max, category.order ?? 0),
        -1,
      ) + 1;
    setCategories((prev) => [...prev, { id, name, order }]);
    return { id, name };
  }, [categories]);

  const renameCategory = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (trimmed === "置顶") {
      setToast("「置顶」是系统保留分类名，请换一个名称");
      return;
    }
    setCategories((prev) =>
      prev.map((category) =>
        category.id === id ? { ...category, name: trimmed } : category,
      ),
    );
  }, []);

  const deleteCategory = useCallback((id: string) => {
    setCategories((prev) => {
      const remaining = prev.filter((category) => category.id !== id);
      return remaining.map((category, index) => ({
        ...category,
        order: index,
      }));
    });
    setNotes((prev) => {
      let maxOrder = -1;
      for (const note of prev) {
        if ((note.category_id ?? null) === null) {
          maxOrder = Math.max(maxOrder, note.order ?? 0);
        }
      }
      return prev.map((note) => {
        if (note.category_id !== id) return note;
        maxOrder += 1;
        return { ...note, category_id: null, order: maxOrder };
      });
    });
    setToast("分类已删除，其中的笔记已移至未分类");
  }, []);

  const copyNoteToClipboard = useCallback((id: string) => {
    setClipboard({ noteId: id, cut: false });
    setToast("已复制笔记");
  }, []);

  const cutNoteToClipboard = useCallback((id: string) => {
    setClipboard({ noteId: id, cut: true });
    setToast("已剪切笔记");
  }, []);

  const pasteToCategory = useCallback(
    (categoryId: string | null) => {
      if (!clipboard) return;
      const source = notes.find((note) => note.id === clipboard.noteId);
      if (!source) {
        setClipboard(null);
        return;
      }
      setNotes((prev) => {
        let maxOrder = -1;
        for (const note of prev) {
          if ((note.category_id ?? null) === categoryId) {
            maxOrder = Math.max(maxOrder, note.order ?? 0);
          }
        }
        if (clipboard.cut) {
          return prev.map((note) =>
            note.id === clipboard.noteId
              ? { ...note, category_id: categoryId, order: maxOrder + 1 }
              : note,
          );
        }
        const now = Date.now();
        const copy: Note = {
          ...source,
          id: newId(),
          title: source.title ? `${source.title} 副本` : "",
          pinned: false,
          created_at: now,
          updated_at: now,
          category_id: categoryId,
          order: maxOrder + 1,
        };
        return [...prev, copy];
      });
      if (clipboard.cut) setClipboard(null);
      setToast(clipboard.cut ? "已移动到分类" : "已粘贴副本");
    },
    [clipboard, notes],
  );

  const copyNotePath = useCallback(
    async (id: string) => {
      try {
        const path = await noteTxtPath(id);
        const ok = await copyTextToClipboard(path);
        setToast(ok ? `已复制路径：${path}` : "复制路径失败");
      } catch (err) {
        console.error("note_txt_path failed", err);
        setToast("复制路径失败");
      }
    },
    [],
  );

  const requestDeleteNote = useCallback((id: string) => {
    setSelectedId(id);
    setConfirmDelete(true);
  }, []);

  const reorderCategories = useCallback(
    (fromId: string, toId: string, position: "before" | "after") => {
      setCategories((prev) => {
        const fromIndex = prev.findIndex((category) => category.id === fromId);
        if (fromIndex < 0 || fromId === toId) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        let insertIndex = next.findIndex((category) => category.id === toId);
        if (insertIndex < 0) return prev;
        if (position === "after") insertIndex += 1;
        next.splice(insertIndex, 0, moved);
        return next.map((category, index) => ({
          ...category,
          order: index,
        }));
      });
    },
    [],
  );

  const moveNote = useCallback((noteId: string, target: NoteMoveTarget) => {
    setNotes((prev) => {
      const dragged = prev.find((note) => note.id === noteId);
      if (!dragged) return prev;
      const categoryOf = (note: Note) => note.category_id ?? null;
      if (target.kind === "folder") {
        let maxOrder = -1;
        for (const note of prev) {
          if (note.id !== noteId && categoryOf(note) === target.categoryId) {
            maxOrder = Math.max(maxOrder, note.order ?? 0);
          }
        }
        return prev.map((note) =>
          note.id === noteId
            ? {
                ...note,
                category_id: target.categoryId,
                order: maxOrder + 1,
              }
            : note,
        );
      }
      const targetNote = prev.find((note) => note.id === target.noteId);
      if (!targetNote) return prev;
      const targetCategory = categoryOf(targetNote);
      const siblings = prev
        .filter(
          (note) => note.id !== noteId && categoryOf(note) === targetCategory,
        )
        .sort(
          (a, b) =>
            (a.order ?? 0) - (b.order ?? 0) || a.created_at - b.created_at,
        );
      const targetIndex = siblings.findIndex(
        (note) => note.id === target.noteId,
      );
      if (targetIndex < 0) return prev;
      const insertIndex =
        target.position === "before" ? targetIndex : targetIndex + 1;
      siblings.splice(insertIndex, 0, {
        ...dragged,
        category_id: targetCategory,
      });
      const orderMap = new Map(
        siblings.map((note, index) => [note.id, index]),
      );
      return prev.map((note) => {
        if (note.id === noteId) {
          return {
            ...note,
            category_id: targetCategory,
            order: orderMap.get(note.id) ?? 0,
          };
        }
        const newOrder = orderMap.get(note.id);
        if (newOrder === undefined || (note.order ?? 0) === newOrder) {
          return note;
        }
        return { ...note, order: newOrder };
      });
    });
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

  if (!loaded) {
    return (
      <div className="dir-switch-overlay" role="status" aria-live="polite">
        加载中…
      </div>
    );
  }

  return (
    <div className="shell">
      {RESIZE_HANDLES.map((handle) => (
        <div
          key={handle.dir}
          className={`resize-handle ${handle.className}`}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            if (!("__TAURI_INTERNALS__" in window)) return;
            event.preventDefault();
            void getCurrentWindow()
              .startResizeDragging(handle.dir)
              .catch(() => undefined);
          }}
        />
      ))}
      <div className="frame">
        <div className="frame-inner">
          <header className="titlebar" data-tauri-drag-region>
            <div className="brand" data-tauri-drag-region>
              <Logo size={24} />
              <span>FNote</span>
            </div>
            <div className="titlebar-spacer" data-tauri-drag-region />
            <div
              className="hotkey-hint"
              title={`${formatHotkey(hotkey).join(" + ")} 显示或隐藏窗口`}
            >
              {formatHotkey(hotkey).map((key) => (
                <span className="kbd" key={key}>
                  {key}
                </span>
              ))}
              <span>显示 / 隐藏</span>
            </div>
            <button
              ref={settingsBtnRef}
              className={`win-btn${settingsOpen ? " active" : ""}`}
              onClick={() => {
                setSettingsOpen((open) => !open);
                setRecording(false);
              }}
              title="设置"
              aria-label="设置"
            >
              <SettingsIcon size={16} />
            </button>
            <button
              className="win-btn"
              onClick={hide}
              title="隐藏到托盘"
              aria-label="隐藏到托盘"
            >
              <MinusIcon size={16} />
            </button>
            <button
              className="win-btn close"
              onClick={hide}
              title="隐藏到托盘（退出请用托盘菜单）"
              aria-label="隐藏到托盘"
            >
              <XIcon size={16} />
            </button>
          </header>

          {settingsOpen && (
            <SettingsPanel
              panelRef={settingsRef}
              hotkey={hotkey}
              hotkeyError={hotkeyError}
              recording={recording}
              viewMode={viewMode}
              dataDir={dataDir}
              dataDirIsDefault={dataDirIsDefault}
              dataDirError={dataDirError}
              dataDirNotice={dataDirNotice}
              dataDirBusy={dataDirBusy}
              onClose={() => {
                setSettingsOpen(false);
                setRecording(false);
              }}
              onStartRecording={() => setRecording(true)}
              onChangeViewMode={(mode) => void changeViewMode(mode)}
              onChooseDataDir={() => void chooseDataDir()}
              onResetDataDir={() => void applyDataDir(null)}
            />
          )}

          {hotkeyError && (
            <div className="banner" role="alert">
              <AlertIcon size={15} />
              <span>{hotkeyError}</span>
            </div>
          )}

          {loadError ? (
            <div className="empty">
              <div className="empty-badge">
                <AlertIcon size={26} />
              </div>
              <h3>读取笔记失败</h3>
              <p>{loadError}</p>
              <button
                className="primary"
                onClick={() => window.location.reload()}
              >
                重新载入
              </button>
            </div>
          ) : (
            <div className="workspace">
              <aside className="sidebar">
                <div className="search-row">
                  <label className="search-box">
                    <SearchIcon size={15} />
                    <input
                      ref={searchRef}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="搜索笔记"
                      spellCheck={false}
                    />
                  </label>
                  <button
                    className="add-btn"
                    onClick={() => createNote()}
                    title="新建笔记 (Ctrl+N)"
                    aria-label="新建笔记"
                  >
                    <PlusIcon size={18} />
                  </button>
                </div>

                {viewMode === "category" ? (
                  <CategoryTree
                    notes={notes}
                    categories={categories}
                    selectedId={selectedId}
                    query={query}
                    clipboard={clipboard}
                    onSelect={(id) => {
                      setSelectedId(id);
                      setConfirmDelete(false);
                    }}
                    onCreateNote={(categoryId) => createNote(categoryId)}
                    onCreateCategory={createCategory}
                    onRenameCategory={renameCategory}
                    onDeleteCategory={deleteCategory}
                    onDeleteNote={requestDeleteNote}
                    onCopyNote={copyNoteToClipboard}
                    onCutNote={cutNoteToClipboard}
                    onPasteToCategory={pasteToCategory}
                    onCopyNotePath={(id) => void copyNotePath(id)}
                    onCtxMenuOpenChange={handleCtxMenuOpenChange}
                    onMoveNote={moveNote}
                    onReorderCategories={reorderCategories}
                  />
                ) : (
                  <>
                    <div className="segmented" role="tablist" aria-label="筛选">
                      <button
                        className={filter === "all" ? "active" : ""}
                        onClick={() => setFilter("all")}
                      >
                        全部
                      </button>
                      <button
                        className={filter === "pinned" ? "active" : ""}
                        onClick={() => setFilter("pinned")}
                      >
                        置顶
                      </button>
                    </div>

                    <NotesList
                      visibleNotes={visibleNotes}
                      notes={notes}
                      selectedId={selectedId}
                      categoryLabelOf={categoryLabelOf}
                      onSelectNote={(id) => {
                        setSelectedId(id);
                        setConfirmDelete(false);
                      }}
                    />
                  </>
                )}

                <div className="sidebar-foot">
                  <span>共 {notes.length} 条</span>
                  <span className={`status ${saveState}`}>
                    <span className="status-dot" />
                    {saveState === "saving"
                      ? "保存中…"
                      : saveState === "error"
                        ? "保存失败"
                        : saveState === "saved"
                          ? "已保存"
                          : "就绪"}
                  </span>
                </div>
              </aside>

              <NoteEditor
                selected={selected}
                notes={notes}
                hotkey={hotkey}
                confirmDelete={confirmDelete}
                titleRef={titleRef}
                onUpdateSelected={updateSelected}
                onRequestDelete={() => setConfirmDelete(true)}
                onDeleteSelected={deleteSelected}
                onCancelDelete={() => setConfirmDelete(false)}
                onCreateNote={() => createNote()}
              />
            </div>
          )}
        </div>
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {dataDirBusy && (
        <div className="dir-switch-overlay" role="status" aria-live="polite">
          正在切换数据目录…
        </div>
      )}
    </div>
  );
}
