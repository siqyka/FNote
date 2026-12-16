export type Note = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  created_at: number;
  updated_at: number;
};

export type HotkeyState = {
  hotkey: string;
  error: string | null;
};

export type DataDirInfo = {
  dir: string;
  is_default: boolean;
  notice: string | null;
};
