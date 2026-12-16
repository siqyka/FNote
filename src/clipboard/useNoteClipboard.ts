import { useCallback, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { NoteClipboard } from "../categories/types";
import type { Note } from "../notes/types";
import { copyTextToClipboard } from "./api";

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function useNoteClipboard(
  notes: Note[],
  setNotes: Dispatch<SetStateAction<Note[]>>,
  setToast: Dispatch<SetStateAction<string | null>>,
  noteTxtPath: (id: string) => Promise<string>,
) {
  const [clipboard, setClipboard] = useState<NoteClipboard | null>(null);

  const copyNoteToClipboard = useCallback((id: string) => {
    setClipboard({ noteId: id, cut: false });
    setToast("已复制笔记");
  }, []);

  const cutNoteToClipboard = useCallback((id: string) => {
    setClipboard({ noteId: id, cut: true });
    setToast("已剪切笔记");
  }, []);

  const pasteToCategory = useCallback(
    (categoryId: string | null) => {
      if (!clipboard) return;
      const source = notes.find((note) => note.id === clipboard.noteId);
      if (!source) {
        setClipboard(null);
        return;
      }
      setNotes((prev) => {
        let maxOrder = -1;
        for (const note of prev) {
          if ((note.category_id ?? null) === categoryId) {
            maxOrder = Math.max(maxOrder, note.order ?? 0);
          }
        }
        if (clipboard.cut) {
          return prev.map((note) =>
            note.id === clipboard.noteId
              ? { ...note, category_id: categoryId, order: maxOrder + 1 }
              : note,
          );
        }
        const now = Date.now();
        const copy: Note = {
          ...source,
          id: newId(),
          title: source.title ? `${source.title} 副本` : "",
          pinned: false,
          created_at: now,
          updated_at: now,
          category_id: categoryId,
          order: maxOrder + 1,
        };
        return [...prev, copy];
      });
      if (clipboard.cut) setClipboard(null);
      setToast(clipboard.cut ? "已移动到分类" : "已粘贴副本");
    },
    [clipboard, notes],
  );

  const copyNotePath = useCallback(async (id: string) => {
    try {
      const path = await noteTxtPath(id);
      const ok = await copyTextToClipboard(path);
      setToast(ok ? `已复制路径：${path}` : "复制路径失败");
    } catch (err) {
      console.error("note_txt_path failed", err);
      setToast("复制路径失败");
    }
  }, []);

  return {
    clipboard,
    copyNoteToClipboard,
    cutNoteToClipboard,
    pasteToCategory,
    copyNotePath,
  };
}
