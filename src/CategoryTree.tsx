import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import type {
  Category,
  Note,
  NoteClipboard,
  NoteMoveTarget,
} from "./types";
import { ChevronIcon, FolderIcon, NoteIcon, PinIcon } from "./icons";

type Props = {
  notes: Note[];
  categories: Category[];
  selectedId: string | null;
  query: string;
  clipboard: NoteClipboard | null;
  onSelect: (id: string) => void;
  onCreateNote: (categoryId: string | null) => void;
  onCreateCategory: () => { id: string; name: string };
  onRenameCategory: (id: string, name: string) => void;
  onDeleteCategory: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onCopyNote: (id: string) => void;
  onCutNote: (id: string) => void;
  onPasteToCategory: (categoryId: string | null) => void;
  onCopyNotePath: (id: string) => void;
  onCtxMenuOpenChange: (open: boolean) => void;
  onMoveNote: (noteId: string, target: NoteMoveTarget) => void;
  onReorderCategories: (
    fromId: string,
    toId: string,
    position: "before" | "after",
  ) => void;
};

type DropTarget =
  | { kind: "file"; noteId: string; position: "before" | "after" }
  | { kind: "folder"; categoryId: string | null }
  | { kind: "category"; categoryId: string; position: "before" | "after" };

type MenuState =
  | { kind: "note"; noteId: string; x: number; y: number }
  | { kind: "folder"; categoryId: string | null; x: number; y: number }
  | { kind: "blank"; x: number; y: number };

type DragState = {
  kind: "note" | "category";
  id: string;
  startX: number;
  startY: number;
  active: boolean;
};

type MenuItem = {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  action: () => void;
};

const MENU_WIDTH = 150;
const MENU_ITEM_HEIGHT = 30;
const PINNED_KEY = "__pinned__";

export default function CategoryTree({
  notes,
  categories,
  selectedId,
  query,
  clipboard,
  onSelect,
  onCreateNote,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
  onDeleteNote,
  onCopyNote,
  onCutNote,
  onPasteToCategory,
  onCopyNotePath,
  onCtxMenuOpenChange,
  onMoveNote,
  onReorderCategories,
}: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [dragVisual, setDragVisual] = useState<{
    kind: "note" | "category";
    id: string;
  } | null>(null);

  const treeRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dropRef = useRef<DropTarget | null>(null);
  const suppressClickRef = useRef(false);

  const validCategoryIds = useMemo(
    () => new Set(categories.map((category) => category.id)),
    [categories],
  );

  const categoryOf = (note: Note): string | null =>
    note.category_id && validCategoryIds.has(note.category_id)
      ? note.category_id
      : null;

  const matchesQuery = (note: Note): boolean => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      note.title.toLowerCase().includes(q) || note.body.toLowerCase().includes(q)
    );
  };

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.(".ctx-menu")) return;
      setMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  useEffect(() => {
    onCtxMenuOpenChange(menu !== null);
  }, [menu, onCtxMenuOpenChange]);

  useEffect(
    () => () => {
      onCtxMenuOpenChange(false);
    },
    [onCtxMenuOpenChange],
  );

  useEffect(
    () => () => {
      dragCleanupRef.current?.();
    },
    [],
  );

  const toggleCollapse = (categoryId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const finishRename = () => {
    if (renamingId === null) return;
    const value = renameValue.trim();
    if (value) onRenameCategory(renamingId, value);
    setRenamingId(null);
  };

  const commitDrop = (
    state: { kind: "note" | "category"; id: string },
    target: DropTarget,
  ) => {
    if (state.kind === "note") {
      if (target.kind === "file") {
        onMoveNote(state.id, {
          kind: "file",
          noteId: target.noteId,
          position: target.position,
        });
      } else if (target.kind === "folder") {
        onMoveNote(state.id, { kind: "folder", categoryId: target.categoryId });
      }
    } else if (target.kind === "category") {
      onReorderCategories(state.id, target.categoryId, target.position);
    }
  };

  const startDrag = (
    event: ReactPointerEvent,
    kind: "note" | "category",
    id: string,
  ) => {
    if (event.button !== 0) return;
    const origin = event.target as HTMLElement;
    if (origin.closest("button, input, textarea")) return;

    dragCleanupRef.current?.();

    dragRef.current = {
      kind,
      id,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };

    const onMove = (moveEvent: PointerEvent) => {
      const state = dragRef.current;
      if (!state) return;
      if (!state.active) {
        if (
          Math.abs(moveEvent.clientX - state.startX) < 5 &&
          Math.abs(moveEvent.clientY - state.startY) < 5
        ) {
          return;
        }
        state.active = true;
        setDragVisual({ kind: state.kind, id: state.id });
      }
      moveEvent.preventDefault();

      const element = document.elementFromPoint(
        moveEvent.clientX,
        moveEvent.clientY,
      ) as HTMLElement | null;
      const dropElement = element?.closest<HTMLElement>("[data-drop]");
      let next: DropTarget | null = null;
      if (dropElement && treeRef.current?.contains(dropElement)) {
        const dropKind = dropElement.dataset.drop;
        if (dropKind === "file") {
          const noteId = dropElement.dataset.noteId;
          if (state.kind === "note" && noteId && noteId !== state.id) {
            const rect = dropElement.getBoundingClientRect();
            next = {
              kind: "file",
              noteId,
              position:
                moveEvent.clientY < rect.top + rect.height / 2
                  ? "before"
                  : "after",
            };
          }
        } else if (dropKind === "folder") {
          const raw = dropElement.dataset.categoryId ?? "";
          const categoryId = raw === "__none__" ? null : raw;
          if (state.kind === "note") {
            next = { kind: "folder", categoryId };
          } else if (categoryId !== null && categoryId !== state.id) {
            const rect = dropElement.getBoundingClientRect();
            next = {
              kind: "category",
              categoryId,
              position:
                moveEvent.clientY < rect.top + rect.height / 2
                  ? "before"
                  : "after",
            };
          }
        }
      }
      dropRef.current = next;
      setDropTarget(next);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      dragCleanupRef.current = null;
      dragRef.current = null;
      dropRef.current = null;
      setDropTarget(null);
      setDragVisual(null);
    };

    const onUp = () => {
      const state = dragRef.current;
      const target = dropRef.current;
      cleanup();
      if (state?.active) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
        if (target) commitDrop(state, target);
      }
    };

    const onCancel = () => {
      cleanup();
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const renderFile = (note: Note, interactive = true) => {
    const dropClass =
      dropTarget?.kind === "file" && dropTarget.noteId === note.id
        ? ` drop-${dropTarget.position}`
        : "";
    const dragClass =
      dragVisual?.kind === "note" && dragVisual.id === note.id
        ? " dragging"
        : "";
    const cutClass =
      clipboard?.cut && clipboard.noteId === note.id ? " cut" : "";
    return (
      <div
        key={note.id}
        className={`tree-file${note.id === selectedId ? " active" : ""}${dropClass}${dragClass}${cutClass}`}
        data-drop={interactive ? "file" : undefined}
        data-note-id={interactive ? note.id : undefined}
        onPointerDown={(event) => {
          if (interactive) startDrag(event, "note", note.id);
        }}
        onClick={() => {
          if (suppressClickRef.current) return;
          onSelect(note.id);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setMenu({ kind: "note", noteId: note.id, x: event.clientX, y: event.clientY });
        }}
        title={note.title.trim() || "无标题"}
      >
        <span className="tree-file-icon">
          {note.pinned ? <PinIcon size={11} /> : <NoteIcon size={12} />}
        </span>
        <span className="tree-file-name">{note.title.trim() || "无标题"}</span>
      </div>
    );
  };

  const renderFolder = (
    kind: "category" | "uncategorized" | "pinned",
    categoryId: string | null,
    name: string,
  ) => {
    const isPinned = kind === "pinned";
    const isUncategorized = kind === "uncategorized";
    const collapseKey = isPinned
      ? PINNED_KEY
      : isUncategorized
        ? null
        : categoryId;
    const collapsedNow = collapseKey !== null && collapsed.has(collapseKey);
    const folderNotes = isPinned
      ? notes
          .filter((note) => note.pinned && matchesQuery(note))
          .sort((a, b) => b.updated_at - a.updated_at)
      : notes
          .filter((note) => categoryOf(note) === categoryId && matchesQuery(note))
          .sort(
            (a, b) =>
              (a.order ?? 0) - (b.order ?? 0) || a.created_at - b.created_at,
          );
    const dropClass = isPinned
      ? ""
      : dropTarget?.kind === "category" &&
          !isUncategorized &&
          dropTarget.categoryId === categoryId
        ? ` drop-${dropTarget.position}`
        : dropTarget?.kind === "folder" &&
            dropTarget.categoryId === (isUncategorized ? null : categoryId)
          ? " drop-inside"
          : "";
    const dragClass =
      dragVisual?.kind === "category" && dragVisual.id === categoryId
        ? " dragging"
        : "";
    return (
      <div
        className="tree-folder"
        key={isPinned ? PINNED_KEY : (categoryId ?? "__none__")}
      >
        <div
          className={`tree-folder-head${dropClass}${dragClass}`}
          data-drop={isPinned ? undefined : "folder"}
          data-category-id={isPinned ? undefined : (categoryId ?? "__none__")}
          onPointerDown={(event) => {
            if (kind === "category" && categoryId !== null) {
              startDrag(event, "category", categoryId);
            }
          }}
          onClick={() => {
            if (suppressClickRef.current || collapseKey === null) return;
            toggleCollapse(collapseKey);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (isPinned) return;
            setMenu({
              kind: "folder",
              categoryId,
              x: event.clientX,
              y: event.clientY,
            });
          }}
        >
          <span
            className={`tree-chevron${collapsedNow ? "" : " open"}${collapseKey === null ? " hidden" : ""}`}
          >
            <ChevronIcon size={11} />
          </span>
          <span className={`tree-folder-icon${isPinned ? " pinned" : ""}`}>
            <FolderIcon size={15} open={!collapsedNow} />
          </span>
          {kind === "category" &&
          renamingId !== null &&
          renamingId === categoryId ? (
            <input
              className="tree-rename-input"
              value={renameValue}
              autoFocus
              onChange={(event) => setRenameValue(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  finishRename();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setRenamingId(null);
                }
              }}
              onBlur={finishRename}
            />
          ) : (
            <span className="tree-folder-name">{name}</span>
          )}
          <span className="tree-folder-count">{folderNotes.length}</span>
        </div>
        {!collapsedNow && (
          <div className="tree-files">
            {folderNotes.map((note) => renderFile(note, !isPinned))}
          </div>
        )}
      </div>
    );
  };

  const scrollToEnd = () => {
    requestAnimationFrame(() => {
      if (treeRef.current) treeRef.current.scrollTop = treeRef.current.scrollHeight;
    });
  };

  let menuItems: MenuItem[] = [];
  if (menu?.kind === "note") {
    const noteId = menu.noteId;
    menuItems = [
      {
        label: "复制",
        action: () => onCopyNote(noteId),
      },
      {
        label: "剪切",
        action: () => onCutNote(noteId),
      },
      {
        label: "删除",
        danger: true,
        action: () => onDeleteNote(noteId),
      },
      {
        label: "复制路径",
        action: () => onCopyNotePath(noteId),
      },
    ];
  } else if (menu?.kind === "folder") {
    const categoryId = menu.categoryId;
    menuItems = [{ label: "新建笔记", action: () => onCreateNote(categoryId) }];
    if (categoryId !== null) {
      menuItems.push({
        label: "重命名",
        action: () => {
          const category = categories.find((item) => item.id === categoryId);
          if (!category) return;
          setRenamingId(category.id);
          setRenameValue(category.name);
        },
      });
    }
    menuItems.push({
      label: "粘贴",
      disabled: !clipboard,
      action: () => onPasteToCategory(categoryId),
    });
    if (categoryId !== null) {
      menuItems.push({
        label: "删除",
        danger: true,
        action: () => onDeleteCategory(categoryId),
      });
    }
  } else if (menu?.kind === "blank") {
    menuItems = [
      {
        label: "新建笔记",
        action: () => {
          onCreateNote(null);
          scrollToEnd();
        },
      },
      {
        label: "新建分类",
        action: () => {
          const created = onCreateCategory();
          setRenamingId(created.id);
          setRenameValue(created.name);
          scrollToEnd();
        },
      },
    ];
  }

  const menuHeight = menuItems.length * MENU_ITEM_HEIGHT + 12;
  const menuLeft =
    menu === null
      ? 0
      : Math.min(menu.x, Math.max(8, window.innerWidth - MENU_WIDTH - 8));
  const menuTop =
    menu === null
      ? 0
      : Math.min(menu.y, Math.max(8, window.innerHeight - menuHeight - 8));

  return (
    <div
      className={`tree${dragVisual ? " dragging-active" : ""}`}
      ref={treeRef}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ kind: "blank", x: event.clientX, y: event.clientY });
      }}
    >
      {notes.some((note) => note.pinned) &&
        renderFolder("pinned", null, "置顶")}
      {categories.map((category) =>
        renderFolder("category", category.id, category.name),
      )}
      {renderFolder("uncategorized", null, "未分类")}
      {menu &&
        createPortal(
          <div
            className="ctx-menu"
            style={{ left: menuLeft, top: menuTop, width: MENU_WIDTH }}
            onPointerDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            {menuItems.map((item) => (
              <button
                key={item.label}
                className={`ctx-item${item.danger ? " danger" : ""}`}
                disabled={item.disabled}
                onClick={() => {
                  setMenu(null);
                  if (item.disabled) return;
                  item.action();
                  if (menu.kind === "folder") {
                    setCollapsed((prev) => {
                      if (
                        menu.categoryId === null ||
                        !prev.has(menu.categoryId)
                      ) {
                        return prev;
                      }
                      const next = new Set(prev);
                      next.delete(menu.categoryId);
                      return next;
                    });
                  }
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
