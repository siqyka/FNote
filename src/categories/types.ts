import type { Note } from "../notes/types";

export type Category = {
  id: string;
  name: string;
  order: number;
};

export type NoteClipboard = {
  noteId: string;
  cut: boolean;
};

export type NoteMoveTarget =
  | { kind: "folder"; categoryId: string | null }
  | { kind: "file"; noteId: string; position: "before" | "after" };

export type CategoryTreeProps = {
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
