import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { NoteMoveTarget } from "../categories/types";
import type { Note } from "./types";

type Filter = "all" | "pinned";

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function sortNotes(list: Note[]): Note[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updated_at - a.updated_at;
  });
}

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const createNote = useCallback((categoryId: string | null = null) => {
    const now = Date.now();
    const id = newId();
    setNotes((prev) => {
      let maxOrder = -1;
      for (const item of prev) {
        if (
          (item.category_id ?? null) === categoryId &&
          (item.order ?? 0) > maxOrder
        ) {
          maxOrder = item.order ?? 0;
        }
      }
      const note: Note = {
        id,
        title: "",
        body: "",
        pinned: false,
        created_at: now,
        updated_at: now,
        category_id: categoryId,
        order: maxOrder + 1,
      };
      return [note, ...prev];
    });
    setFilter("all");
    setQuery("");
    setSelectedId(id);
    setConfirmDelete(false);
    requestAnimationFrame(() => titleRef.current?.focus());
  }, []);

  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortNotes(notes).filter((note) => {
      if (filter === "pinned" && !note.pinned) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.body.toLowerCase().includes(q)
      );
    });
  }, [notes, query, filter]);

  const selected = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId],
  );

  const updateSelected = useCallback(
    (patch: Partial<Pick<Note, "title" | "body" | "pinned">>) => {
      setNotes((prev) =>
        prev.map((note) =>
          note.id === selectedId
            ? { ...note, ...patch, updated_at: Date.now() }
            : note,
        ),
      );
    },
    [selectedId],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const target = selectedId;
    setNotes((prev) => prev.filter((note) => note.id !== target));
    setSelectedId(null);
    setConfirmDelete(false);
  }, [selectedId]);

  const requestDeleteNote = useCallback((id: string) => {
    setSelectedId(id);
    setConfirmDelete(true);
  }, []);

  const moveNote = useCallback((noteId: string, target: NoteMoveTarget) => {
    setNotes((prev) => {
      const dragged = prev.find((note) => note.id === noteId);
      if (!dragged) return prev;
      const categoryOf = (note: Note) => note.category_id ?? null;
      if (target.kind === "folder") {
        let maxOrder = -1;
        for (const note of prev) {
          if (note.id !== noteId && categoryOf(note) === target.categoryId) {
            maxOrder = Math.max(maxOrder, note.order ?? 0);
          }
        }
        return prev.map((note) =>
          note.id === noteId
            ? {
                ...note,
                category_id: target.categoryId,
                order: maxOrder + 1,
              }
            : note,
        );
      }
      const targetNote = prev.find((note) => note.id === target.noteId);
      if (!targetNote) return prev;
      const targetCategory = categoryOf(targetNote);
      const siblings = prev
        .filter(
          (note) => note.id !== noteId && categoryOf(note) === targetCategory,
        )
        .sort(
          (a, b) =>
            (a.order ?? 0) - (b.order ?? 0) || a.created_at - b.created_at,
        );
      const targetIndex = siblings.findIndex(
        (note) => note.id === target.noteId,
      );
      if (targetIndex < 0) return prev;
      const insertIndex =
        target.position === "before" ? targetIndex : targetIndex + 1;
      siblings.splice(insertIndex, 0, {
        ...dragged,
        category_id: targetCategory,
      });
      const orderMap = new Map(
        siblings.map((note, index) => [note.id, index]),
      );
      return prev.map((note) => {
        if (note.id === noteId) {
          return {
            ...note,
            category_id: targetCategory,
            order: orderMap.get(note.id) ?? 0,
          };
        }
        const newOrder = orderMap.get(note.id);
        if (newOrder === undefined || (note.order ?? 0) === newOrder) {
          return note;
        }
        return { ...note, order: newOrder };
      });
    });
  }, []);

  return {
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
  };
}

export function useSelectionCorrection(
  notes: Note[],
  visibleNotes: Note[],
  selectedId: string | null,
  loaded: boolean,
  setSelectedId: Dispatch<SetStateAction<string | null>>,
) {
  useEffect(() => {
    if (!loaded) return;
    if (selectedId && notes.some((note) => note.id === selectedId)) return;
    setSelectedId(visibleNotes[0]?.id ?? null);
  }, [notes, visibleNotes, selectedId, loaded]);
}
