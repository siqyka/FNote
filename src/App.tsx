import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getDataDirInfo,
  getHotkeyState,
  hideMainWindow,
  loadNotes,
  onNewNote,
  pickDataDir,
  saveNotes,
  setDataDir as setDataDirConfig,
  setHotkey,
} from "./lib/storage";
import type { Note } from "./types";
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
  if (event.metaKey) parts.push("Win");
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

function snippetOf(note: Note): string {
  const text = note.body.replace(/\s+/g, " ").trim();
  return text || "（空笔记）";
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

  const titleRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const skipPersist = useRef(false);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedNotes, hotkeyInfo, dirInfo] = await Promise.all([
          loadNotes(),
          getHotkeyState(),
          getDataDirInfo(),
        ]);
        if (cancelled) return;
        const sorted = sortNotes(loadedNotes);
        skipPersist.current = true;
        setNotes(sorted);
        setSelectedId(sorted[0]?.id ?? null);
        setHotkeyValue(hotkeyInfo.hotkey);
        setHotkeyError(hotkeyInfo.error);
        setDataDir(dirInfo.dir);
        setDataDirIsDefault(dirInfo.is_default);
        setSaveState("saved");
        setLoaded(true);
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

  const persist = useCallback((next: Note[]) => {
    pendingSaves.current += 1;
    setSaveState("saving");
    saveChain.current = saveChain.current
      .catch(() => undefined)
      .then(() => saveNotes(next))
      .then(() => {
        pendingSaves.current -= 1;
        if (pendingSaves.current === 0) setSaveState("saved");
      })
      .catch((err) => {
        pendingSaves.current -= 1;
        setSaveState("error");
        console.error("save_notes failed", err);
      });
  }, []);

  useEffect(() => {
    if (!loaded || loadError) return;
    if (skipPersist.current) {
      skipPersist.current = false;
      return;
    }
    persist(notes);
  }, [notes, loaded, loadError, persist]);

  const createNote = useCallback(() => {
    const now = Date.now();
    const note: Note = {
      id: newId(),
      title: "",
      body: "",
      pinned: false,
      created_at: now,
      updated_at: now,
    };
    setFilter("all");
    setQuery("");
    setNotes((prev) => [note, ...prev]);
    setSelectedId(note.id);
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
    setDataDirError(null);
    setDataDirNotice(null);
    setDataDirBusy(true);
    try {
      await saveChain.current.catch(() => undefined);
      const info = await setDataDirConfig(path);
      setDataDir(info.dir);
      setDataDirIsDefault(info.is_default);
      setDataDirNotice(info.notice ?? null);
      const fresh = sortNotes(await loadNotes());
      skipPersist.current = true;
      setNotes(fresh);
      setSelectedId(fresh[0]?.id ?? null);
      setConfirmDelete(false);
      setSaveState("saved");
    } catch (err) {
      setDataDirError(String(err));
    } finally {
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
  }, [confirmDelete, query, createNote, recording, settingsOpen, applyHotkey]);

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

  return (
    <div className="shell">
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
                    onClick={createNote}
                    title="新建笔记 (Ctrl+N)"
                    aria-label="新建笔记"
                  >
                    <PlusIcon size={18} />
                  </button>
                </div>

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
                        <span>{note.title.trim() || "无标题"}</span>
                      </div>
                      <div className="note-item-snippet">{snippetOf(note)}</div>
                      <div className="note-item-meta">
                        <span>{formatTime(note.updated_at)}</span>
                      </div>
                    </button>
                  ))}
                  {visibleNotes.length === 0 && (
                    <div className="list-empty">
                      {notes.length === 0 ? "还没有笔记" : "没有找到匹配的笔记"}
                    </div>
                  )}
                </div>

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
                      <button className="primary" onClick={createNote}>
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
    </div>
  );
}
