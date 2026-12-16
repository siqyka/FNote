import "./editor.css";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { NoteIcon, PinIcon, PlusIcon, TrashIcon } from "../icons";
import { formatTime } from "./format";
import { TextContextMenu, type TextMenuItem } from "./TextContextMenu";
import type { Note } from "./types";

type TextField = "title" | "body";

type TextMenuState = {
  field: TextField;
  x: number;
  y: number;
  start: number;
  end: number;
};

type Props = {
  selected: Note | null;
  notes: Note[];
  hotkeyHint: string;
  confirmDelete: boolean;
  titleRef: RefObject<HTMLInputElement | null>;
  onUpdateSelected: (
    patch: Partial<Pick<Note, "title" | "body" | "pinned">>,
  ) => void;
  onRequestDelete: () => void;
  onDeleteSelected: () => void;
  onCancelDelete: () => void;
  onCreateNote: () => void;
  onWriteClipboard: (text: string) => Promise<boolean>;
  onReadClipboard: () => Promise<string>;
  onNotify: (message: string) => void;
  onCtxMenuOpenChange: (open: boolean) => void;
};

export function NoteEditor({
  selected,
  notes,
  hotkeyHint,
  confirmDelete,
  titleRef,
  onUpdateSelected,
  onRequestDelete,
  onDeleteSelected,
  onCancelDelete,
  onCreateNote,
  onWriteClipboard,
  onReadClipboard,
  onNotify,
  onCtxMenuOpenChange,
}: Props) {
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const latestSelected = useRef(selected);
  latestSelected.current = selected;
  const [textMenu, setTextMenu] = useState<TextMenuState | null>(null);

  useEffect(() => {
    onCtxMenuOpenChange(textMenu !== null);
  }, [textMenu, onCtxMenuOpenChange]);

  useEffect(
    () => () => {
      onCtxMenuOpenChange(false);
    },
    [onCtxMenuOpenChange],
  );

  useEffect(() => {
    setTextMenu(null);
  }, [selected?.id]);

  useEffect(() => {
    if (!textMenu) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".ctx-menu")) return;
      setTextMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTextMenu(null);
      }
    };
    const close = () => setTextMenu(null);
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
  }, [textMenu]);

  const focusField = (field: TextField) => {
    if (field === "title") return titleRef.current;
    return bodyRef.current;
  };

  const openTextMenu = (
    event: ReactMouseEvent<HTMLInputElement | HTMLTextAreaElement>,
    field: TextField,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const el = event.currentTarget;
    setTextMenu({
      field,
      x: event.clientX,
      y: event.clientY,
      start: el.selectionStart ?? 0,
      end: el.selectionEnd ?? 0,
    });
  };

  const updateFieldValue = (field: TextField, value: string, caret: number) => {
    onUpdateSelected(field === "title" ? { title: value } : { body: value });
    window.setTimeout(() => {
      const el = focusField(field);
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    }, 0);
  };

  const runTextAction = async (
    action: "cut" | "copy" | "paste" | "selectAll",
  ) => {
    if (!textMenu) return;
    const original = latestSelected.current;
    if (!original) return;
    const field = textMenu.field;
    const readValue = (note: Note) => (field === "title" ? note.title : note.body);
    const initialValue = readValue(original);
    const start = Math.max(0, Math.min(textMenu.start, initialValue.length));
    const end = Math.max(start, Math.min(textMenu.end, initialValue.length));

    if (action === "selectAll") {
      const el = focusField(field);
      el?.focus();
      if (field === "title") titleRef.current?.select();
      else bodyRef.current?.select();
      return;
    }

    if (action === "copy" || action === "cut") {
      const chosen = initialValue.slice(start, end);
      if (!chosen) return;
      let copied: boolean;
      try {
        copied = await onWriteClipboard(chosen);
      } catch {
        copied = false;
      }
      if (!copied) {
        onNotify("复制到剪贴板失败");
        return;
      }
      if (action === "copy") return;
      const current = latestSelected.current;
      if (!current || current.id !== original.id) return;
      const value = readValue(current);
      if (value.slice(start, end) !== chosen) return;
      updateFieldValue(field, value.slice(0, start) + value.slice(end), start);
      return;
    }

    let clip: string;
    try {
      clip = await onReadClipboard();
    } catch {
      onNotify("读取剪贴板失败");
      return;
    }
    if (!clip) return;
    const current = latestSelected.current;
    if (!current || current.id !== original.id) return;
    const value = readValue(current);
    const safeEnd = Math.max(start, Math.min(end, value.length));
    if (field === "title") {
      const max = 200;
      const room = Math.max(0, max - (value.length - (safeEnd - start)));
      clip = clip.slice(0, room);
      if (!clip) return;
    }
    updateFieldValue(
      field,
      value.slice(0, start) + clip + value.slice(safeEnd),
      start + clip.length,
    );
  };

  const textMenuItems: TextMenuItem[] = textMenu
    ? [
        {
          label: "剪切",
          disabled: textMenu.start >= textMenu.end,
          action: () => void runTextAction("cut"),
        },
        {
          label: "复制",
          disabled: textMenu.start >= textMenu.end,
          action: () => void runTextAction("copy"),
        },
        {
          label: "粘贴",
          action: () => void runTextAction("paste"),
        },
        {
          label: "全选",
          action: () => void runTextAction("selectAll"),
        },
      ]
    : [];

  return (
    <>
      <main className="editor-pane">
        {selected ? (
          <>
            <div className="editor-head">
              <input
                ref={titleRef}
                className="title-input"
                value={selected.title}
                onChange={(event) =>
                  onUpdateSelected({ title: event.target.value })
                }
                onContextMenu={(event) => openTextMenu(event, "title")}
                placeholder="标题"
                spellCheck={false}
                maxLength={200}
              />
              <div className="editor-actions">
                <button
                  className={`icon-btn${selected.pinned ? " active" : ""}`}
                  onClick={() =>
                    onUpdateSelected({ pinned: !selected.pinned })
                  }
                  title={selected.pinned ? "取消置顶" : "置顶"}
                  aria-label="置顶"
                >
                  <PinIcon size={16} />
                </button>
                <button
                  className="icon-btn danger"
                  onClick={onRequestDelete}
                  title="删除笔记"
                  aria-label="删除笔记"
                >
                  <TrashIcon size={16} />
                </button>
              </div>
            </div>

            <textarea
              ref={bodyRef}
              className="editor-body"
              value={selected.body}
              onChange={(event) =>
                onUpdateSelected({ body: event.target.value })
              }
              onContextMenu={(event) => openTextMenu(event, "body")}
              placeholder="写点什么…"
              spellCheck={false}
            />

            <div className="editor-foot">
              {confirmDelete ? (
                <div className="confirm-delete">
                  <span>删除这条笔记？</span>
                  <button className="danger" onClick={onDeleteSelected}>
                    删除
                  </button>
                  <button onClick={onCancelDelete}>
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
                ? `按 ${hotkeyHint} 随时呼出 FNote，内容会自动保存在本机。`
                : "从左侧列表选择一条笔记，或新建一条。"}
            </p>
            {notes.length === 0 && (
              <button className="primary" onClick={onCreateNote}>
                <PlusIcon size={14} />
                新建笔记
              </button>
            )}
          </div>
        )}
      </main>
      {textMenu && (
        <TextContextMenu
          x={textMenu.x}
          y={textMenu.y}
          items={textMenuItems}
          onDismiss={() => setTextMenu(null)}
        />
      )}
    </>
  );
}
