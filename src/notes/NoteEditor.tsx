import "./editor.css";
import type { RefObject } from "react";
import { NoteIcon, PinIcon, PlusIcon, TrashIcon } from "../icons";
import { formatHotkey } from "../settings/hotkey";
import { formatTime } from "./format";
import type { Note } from "./types";

type Props = {
  selected: Note | null;
  notes: Note[];
  hotkey: string;
  confirmDelete: boolean;
  titleRef: RefObject<HTMLInputElement | null>;
  onUpdateSelected: (
    patch: Partial<Pick<Note, "title" | "body" | "pinned">>,
  ) => void;
  onRequestDelete: () => void;
  onDeleteSelected: () => void;
  onCancelDelete: () => void;
  onCreateNote: () => void;
};

export function NoteEditor({
  selected,
  notes,
  hotkey,
  confirmDelete,
  titleRef,
  onUpdateSelected,
  onRequestDelete,
  onDeleteSelected,
  onCancelDelete,
  onCreateNote,
}: Props) {
  return (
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
            className="editor-body"
            value={selected.body}
            onChange={(event) =>
              onUpdateSelected({ body: event.target.value })
            }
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
              ? `按 ${formatHotkey(hotkey).join(" + ")} 随时呼出 FNote，内容会自动保存在本机。`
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
  );
}
