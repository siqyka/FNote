import "./editor.css";
import { PinIcon } from "../icons";
import { formatTime, snippetOf, titlePreview } from "./format";
import type { Note } from "./types";

type Props = {
  visibleNotes: Note[];
  notes: Note[];
  selectedId: string | null;
  categoryLabelOf: (note: Note) => string;
  onSelectNote: (id: string) => void;
};

export function NotesList({
  visibleNotes,
  notes,
  selectedId,
  categoryLabelOf,
  onSelectNote,
}: Props) {
  return (
    <div className="note-list">
      {visibleNotes.map((note) => (
        <button
          key={note.id}
          className={`note-item${note.id === selectedId ? " active" : ""}`}
          onClick={() => onSelectNote(note.id)}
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
  );
}
