import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getHotkeyFailure,
  hideMainWindow,
  loadNotes,
  onNewNote,
  saveNotes,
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
  TrashIcon,
  XIcon,
} from "./icons";

const HOTKEY = "Alt + Space";

type Filter = "all" | "pinned";
type SaveState = "idle" | "saving" | "saved" | "error";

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
  const [hotkeyError, setHotkeyError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const skipPersist = useRef(false);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedNotes, hotkeyMessage] = await Promise.all([
          loadNotes(),
          getHotkeyFailure(),
        ]);
        if (cancelled) return;
        const sorted = sortNotes(loadedNotes);
        skipPersist.current = true;
        setNotes(sorted);
        setSelectedId(sorted[0]?.id ?? null);
        setHotkeyError(hotkeyMessage ?? null);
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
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
  }, [confirmDelete, query, createNote]);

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
            <div className="hotkey-hint" title={`${HOTKEY} 显示或隐藏窗口`}>
              <span className="kbd">Alt</span>
              <span className="kbd">Space</span>
              <span>显示 / 隐藏</span>
            </div>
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
                        ? "按 Alt + Space 随时呼出 FNote，内容会自动保存在本机。"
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
