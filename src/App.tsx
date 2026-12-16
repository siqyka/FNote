import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import CategoryTree from "./CategoryTree";
import {
  confirmQuit,
  copyTextToClipboard,
  frontendReady,
  getDataDirInfo,
  getHotkeyState,
  getViewMode,
  hideMainWindow,
  loadCategories,
  loadNotes,
  noteTxtPath,
  onNewNote,
  pickDataDir,
  saveCategories,
  saveNotes,
  setDataDir as setDataDirConfig,
  setHotkey,
  setViewMode as saveViewMode,
} from "./lib/storage";
import type {
  Category,
  DataDirInfo,
  Note,
  NoteClipboard,
  NoteMoveTarget,
  ViewMode,
} from "./types";
import {
  AlertIcon,
  Logo,
  MinusIcon,
  NoteIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
  XIcon,
} from "./icons";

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

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
  "MetaLeft",
  "MetaRight",
]);

function formatHotkey(hotkey: string): string[] {
  const names: Record<string, string> = {
    control: "Ctrl",
    ctrl: "Ctrl",
    alt: "Alt",
    shift: "Shift",
    super: "Win",
    cmd: "Win",
    command: "Win",
  };
  return hotkey
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((key) => {
      const lower = key.toLowerCase();
      if (names[lower]) return names[lower];
      if (/^key[a-z]$/i.test(key)) return key.slice(3).toUpperCase();
      if (/^digit\d$/i.test(key)) return key.slice(5);
      return key;
    });
}

function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (MODIFIER_CODES.has(event.code)) return null;
  if (event.code === "Escape" || event.code === "Tab") return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Super");
  if (parts.length === 0) return null;
  parts.push(event.code);
  return parts.join("+");
}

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

function formatTime(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) {
    return `今天 ${hh}:${mm}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return `昨天 ${hh}:${mm}`;
  }
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function truncateChars(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max).join("")}...`;
}

function snippetOf(note: Note): string {
  const firstLine =
    note.body
      .split(/\r?\n/)
      .find((line) => line.trim().length > 0) ?? "";
  const text = firstLine.replace(/\s+/g, " ").trim();
  if (!text) return "（空笔记）";
  return truncateChars(text, 15);
}

function titlePreview(note: Note): string {
  const title = note.title.trim();
  if (!title) return "无标题";
  return truncateChars(title, 10);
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
            <div className="settings-panel" ref={settingsRef}>
              <div className="settings-head">
                <span>设置</span>
                <button
                  className="icon-btn"
                  onClick={() => {
                    setSettingsOpen(false);
                    setRecording(false);
                  }}
                  aria-label="关闭设置"
                >
                  <XIcon size={14} />
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <span className="settings-title">全局热键</span>
                  <span className="settings-desc">显示 / 隐藏 FNote 的快捷键</span>
                </div>
                <div className="hotkey-current">
                  {formatHotkey(hotkey).map((key) => (
                    <span className="kbd" key={key}>
                      {key}
                    </span>
                  ))}
                </div>
              </div>
              {recording ? (
                <div className="recording-box">
                  按下新的组合键…
                  <span>需包含 Ctrl / Alt / Shift / Win，按 Esc 取消</span>
                </div>
              ) : (
                <button
                  className="primary-btn"
                  onClick={() => setRecording(true)}
                >
                  更改热键
                </button>
              )}
              {hotkeyError && (
                <div className="settings-error" role="alert">
                  {hotkeyError}
                </div>
              )}
              <p className="settings-tip">
                若热键被其他程序占用，请先修改或关闭占用它的程序，再回到这里重新设置。
              </p>
              <div className="settings-divider" />
              <div className="settings-row">
                <div>
                  <span className="settings-title">侧栏模式</span>
                  <span className="settings-desc">左侧区域的展示方式</span>
                </div>
                <div className="view-mode-switch" role="tablist" aria-label="侧栏模式">
                  <button
                    className={viewMode === "list" ? "active" : ""}
                    onClick={() => void changeViewMode("list")}
                  >
                    列表
                  </button>
                  <button
                    className={viewMode === "category" ? "active" : ""}
                    onClick={() => void changeViewMode("category")}
                  >
                    分类
                  </button>
                </div>
              </div>
              <div className="settings-divider" />
              <div className="settings-row settings-row-data">
                <div>
                  <span className="settings-title">数据存放位置</span>
                  <span className="settings-desc">笔记与备份所在的文件夹</span>
                </div>
                <button
                  className="ghost-btn"
                  onClick={() => void chooseDataDir()}
                  disabled={dataDirBusy}
                >
                  {dataDirBusy ? "设置中…" : "更改…"}
                </button>
              </div>
              <div className="data-path" title={dataDir}>
                {dataDir || "读取中…"}
              </div>
              {!dataDirIsDefault && (
                <button
                  className="link-btn"
                  onClick={() => void applyDataDir(null)}
                  disabled={dataDirBusy}
                >
                  恢复默认位置
                </button>
              )}
              {dataDirError && (
                <div className="settings-error" role="alert">
                  {dataDirError}
                </div>
              )}
              {dataDirNotice && (
                <p className="settings-tip" role="status">
                  {dataDirNotice}
                </p>
              )}
            </div>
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

                    <div className="note-list">
                      {visibleNotes.map((note) => (
                        <button
                          key={note.id}
                          className={`note-item${note.id === selectedId ? " active" : ""}`}
                          onClick={() => {
                            setSelectedId(note.id);
                            setConfirmDelete(false);
                          }}
                        >
                          <div className="note-item-title">
                            {note.pinned && (
                              <span className="pin-dot">
                                <PinIcon size={11} />
                              </span>
                            )}
                            <span>{titlePreview(note)}</span>
                          </div>
                          <div className="note-item-snippet">
                            {snippetOf(note)}
                          </div>
                          <div className="note-item-meta">
                            <span>{formatTime(note.updated_at)}</span>
                            <span className="note-category">
                              {categoryLabelOf(note)}
                            </span>
                          </div>
                        </button>
                      ))}
                      {visibleNotes.length === 0 && (
                        <div className="list-empty">
                          {notes.length === 0
                            ? "还没有笔记"
                            : "没有找到匹配的笔记"}
                        </div>
                      )}
                    </div>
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

              <main className="editor-pane">
                {selected ? (
                  <>
                    <div className="editor-head">
                      <input
                        ref={titleRef}
                        className="title-input"
                        value={selected.title}
                        onChange={(event) =>
                          updateSelected({ title: event.target.value })
                        }
                        placeholder="标题"
                        spellCheck={false}
                        maxLength={200}
                      />
                      <div className="editor-actions">
                        <button
                          className={`icon-btn${selected.pinned ? " active" : ""}`}
                          onClick={() =>
                            updateSelected({ pinned: !selected.pinned })
                          }
                          title={selected.pinned ? "取消置顶" : "置顶"}
                          aria-label="置顶"
                        >
                          <PinIcon size={16} />
                        </button>
                        <button
                          className="icon-btn danger"
                          onClick={() => setConfirmDelete(true)}
                          title="删除笔记"
                          aria-label="删除笔记"
                        >
                          <TrashIcon size={16} />
                        </button>
                      </div>
                    </div>

                    <textarea
                      className="editor-body"
                      value={selected.body}
                      onChange={(event) =>
                        updateSelected({ body: event.target.value })
                      }
                      placeholder="写点什么…"
                      spellCheck={false}
                    />

                    <div className="editor-foot">
                      {confirmDelete ? (
                        <div className="confirm-delete">
                          <span>删除这条笔记？</span>
                          <button className="danger" onClick={deleteSelected}>
                            删除
                          </button>
                          <button onClick={() => setConfirmDelete(false)}>
                            取消
                          </button>
                        </div>
                      ) : (
                        <span>更新于 {formatTime(selected.updated_at)}</span>
                      )}
                      <span>{selected.body.length} 字符</span>
                    </div>
                  </>
                ) : (
                  <div className="empty">
                    <div className="empty-badge">
                      <NoteIcon size={28} />
                    </div>
                    <h3>
                      {notes.length === 0 ? "记下第一条想法" : "选择一条笔记"}
                    </h3>
                    <p>
                      {notes.length === 0
                        ? `按 ${formatHotkey(hotkey).join(" + ")} 随时呼出 FNote，内容会自动保存在本机。`
                        : "从左侧列表选择一条笔记，或新建一条。"}
                    </p>
                    {notes.length === 0 && (
                      <button className="primary" onClick={() => createNote()}>
                        <PlusIcon size={14} />
                        新建笔记
                      </button>
                    )}
                  </div>
                )}
              </main>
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
