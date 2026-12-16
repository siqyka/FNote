import "./base.css";
import "./shell.css";
import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirmQuit } from "./app/runtime-api";
import {
  RESIZE_HANDLES,
  useAppWindow,
  useNewNoteListener,
} from "./app/useAppWindow";
import { useToast, useToastAutoDismiss } from "./app/useToast";
import CategoryTree from "./categories/CategoryTree";
import { loadCategories } from "./categories/api";
import {
  sortCategories,
  useCategories,
  useCategoriesPersistence,
} from "./categories/useCategories";
import { useNoteClipboard } from "./clipboard/useNoteClipboard";
import {
  copyTextToClipboard,
  readTextFromClipboard,
} from "./clipboard/api";
import { useInitialLoad } from "./composition/useInitialLoad";
import {
  AlertIcon,
  Logo,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  XIcon,
} from "./icons";
import { loadNotes, noteTxtPath } from "./notes/api";
import { NoteEditor } from "./notes/NoteEditor";
import { NotesList } from "./notes/NotesList";
import { sortNotes, useNotes, useSelectionCorrection } from "./notes/useNotes";
import {
  useNotePersistence,
  useNotePersistenceEffects,
} from "./notes/useNotePersistence";
import { shortcutFromEvent } from "./settings/hotkey";
import { formatHotkey } from "./settings/hotkey";
import { SettingsPanel } from "./settings/SettingsPanel";
import { useDataDir } from "./settings/useDataDir";
import { useHotkey } from "./settings/useHotkey";
import { useViewMode } from "./settings/useViewMode";

function useQuitRequested(saveChain: { current: Promise<void> }) {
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
}

export default function App() {
  const { toast, setToast } = useToast();

  const {
    hotkey,
    hotkeyError,
    recording,
    setRecording,
    setHotkeyValue,
    setHotkeyError,
    applyHotkey,
  } = useHotkey();

  const { viewMode, setViewModeState, confirmedViewModeRef, changeViewMode } =
    useViewMode(setToast);

  const {
    notes,
    setNotes,
    selectedId,
    setSelectedId,
    query,
    setQuery,
    filter,
    setFilter,
    confirmDelete,
    setConfirmDelete,
    titleRef,
    visibleNotes,
    selected,
    createNote,
    updateSelected,
    deleteSelected,
    requestDeleteNote,
    moveNote,
  } = useNotes();

  const {
    saveState,
    setSaveState,
    switchingRef,
    skipPersist,
    saveChain,
    retryRef,
    persist,
  } = useNotePersistence();

  const {
    clipboard,
    copyNoteToClipboard,
    cutNoteToClipboard,
    pasteToCategory,
    copyNotePath,
  } = useNoteClipboard(notes, setNotes, setToast, noteTxtPath);

  const {
    categories,
    setCategories,
    skipCategoriesPersist,
    categoriesChain,
    categoryLabelOf,
    createCategory,
    renameCategory,
    deleteCategory,
    reorderCategories,
  } = useCategories(setNotes, setToast);

  const {
    dataDir,
    setDataDir,
    dataDirIsDefault,
    setDataDirIsDefault,
    dataDirError,
    dataDirNotice,
    dataDirBusy,
    applyDataDir,
    chooseDataDir,
  } = useDataDir({
    switchingRef,
    retryRef,
    saveChain,
    categoriesChain,
    skipPersist,
    skipCategoriesPersist,
    setNotes,
    setCategories,
    setSelectedId,
    setConfirmDelete,
    setSaveState,
    loadNotes,
    loadCategories,
    sortNotes,
    sortCategories,
  });

  const { loaded, loadError } = useInitialLoad({
    setNotes,
    setCategories,
    setSelectedId,
    setHotkeyValue,
    setHotkeyError,
    setDataDir,
    setDataDirIsDefault,
    setViewModeState,
    confirmedViewModeRef,
    setSaveState,
    skipPersist,
    skipCategoriesPersist,
  });

  useNotePersistenceEffects(
    notes,
    loaded,
    loadError,
    persist,
    skipPersist,
    retryRef,
  );

  useCategoriesPersistence(
    categories,
    loaded,
    loadError,
    switchingRef,
    skipCategoriesPersist,
    categoriesChain,
    setToast,
  );

  useToastAutoDismiss(toast, setToast);
  useNewNoteListener(createNote);
  useQuitRequested(saveChain);
  useSelectionCorrection(notes, visibleNotes, selectedId, loaded, setSelectedId);

  const {
    settingsOpen,
    setSettingsOpen,
    settingsRef,
    settingsBtnRef,
    searchRef,
    hide,
    handleCtxMenuOpenChange,
  } = useAppWindow({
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
  });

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
                hotkeyHint={formatHotkey(hotkey).join(" + ")}
                confirmDelete={confirmDelete}
                titleRef={titleRef}
                onUpdateSelected={updateSelected}
                onRequestDelete={() => setConfirmDelete(true)}
                onDeleteSelected={deleteSelected}
                onCancelDelete={() => setConfirmDelete(false)}
                onCreateNote={() => createNote()}
                onWriteClipboard={copyTextToClipboard}
                onReadClipboard={readTextFromClipboard}
                onNotify={setToast}
                onCtxMenuOpenChange={handleCtxMenuOpenChange}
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
