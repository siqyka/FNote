export type Note = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  created_at: number;
  updated_at: number;
  category_id: string | null;
  order: number;
};

export type Category = {
  id: string;
  name: string;
  order: number;
};

export type ViewMode = "list" | "category";

export type NoteClipboard = {
  noteId: string;
  cut: boolean;
};

export type NoteMoveTarget =
  | { kind: "folder"; categoryId: string | null }
  | { kind: "file"; noteId: string; position: "before" | "after" };

export type HotkeyState = {
  hotkey: string;
  error: string | null;
};

export type DataDirInfo = {
  dir: string;
  is_default: boolean;
  notice: string | null;
};
