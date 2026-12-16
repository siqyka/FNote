export type ViewMode = "list" | "category";

export type HotkeyState = {
  hotkey: string;
  error: string | null;
};

export type DataDirInfo = {
  dir: string;
  is_default: boolean;
  notice: string | null;
};
