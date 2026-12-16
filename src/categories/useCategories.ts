import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Note } from "../notes/types";
import { saveCategories } from "./api";
import type { Category } from "./types";

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function sortCategories(list: Category[]): Category[] {
  return [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export function useCategories(
  setNotes: Dispatch<SetStateAction<Note[]>>,
  setToast: Dispatch<SetStateAction<string | null>>,
) {
  const [categories, setCategories] = useState<Category[]>([]);
  const skipCategoriesPersist = useRef(false);
  const categoriesChain = useRef<Promise<void>>(Promise.resolve());

  const categoryLabelOf = useCallback(
    (note: Note): string => {
      if (!note.category_id) return "未分类";
      return (
        categories.find((category) => category.id === note.category_id)?.name ??
        "未分类"
      );
    },
    [categories],
  );

  const createCategory = useCallback((): { id: string; name: string } => {
    const id = newId();
    const names = new Set(categories.map((category) => category.name));
    let name = "新分类";
    let suffix = 2;
    while (names.has(name) || name === "置顶") {
      name = `新分类 ${suffix}`;
      suffix += 1;
    }
    const order =
      categories.reduce(
        (max, category) => Math.max(max, category.order ?? 0),
        -1,
      ) + 1;
    setCategories((prev) => [...prev, { id, name, order }]);
    return { id, name };
  }, [categories]);

  const renameCategory = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (trimmed === "置顶") {
      setToast("「置顶」是系统保留分类名，请换一个名称");
      return;
    }
    setCategories((prev) =>
      prev.map((category) =>
        category.id === id ? { ...category, name: trimmed } : category,
      ),
    );
  }, []);

  const deleteCategory = useCallback((id: string) => {
    setCategories((prev) => {
      const remaining = prev.filter((category) => category.id !== id);
      return remaining.map((category, index) => ({
        ...category,
        order: index,
      }));
    });
    setNotes((prev) => {
      let maxOrder = -1;
      for (const note of prev) {
        if ((note.category_id ?? null) === null) {
          maxOrder = Math.max(maxOrder, note.order ?? 0);
        }
      }
      return prev.map((note) => {
        if (note.category_id !== id) return note;
        maxOrder += 1;
        return { ...note, category_id: null, order: maxOrder };
      });
    });
    setToast("分类已删除，其中的笔记已移至未分类");
  }, []);

  const reorderCategories = useCallback(
    (fromId: string, toId: string, position: "before" | "after") => {
      setCategories((prev) => {
        const fromIndex = prev.findIndex((category) => category.id === fromId);
        if (fromIndex < 0 || fromId === toId) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        let insertIndex = next.findIndex((category) => category.id === toId);
        if (insertIndex < 0) return prev;
        if (position === "after") insertIndex += 1;
        next.splice(insertIndex, 0, moved);
        return next.map((category, index) => ({
          ...category,
          order: index,
        }));
      });
    },
    [],
  );

  return {
    categories,
    setCategories,
    skipCategoriesPersist,
    categoriesChain,
    categoryLabelOf,
    createCategory,
    renameCategory,
    deleteCategory,
    reorderCategories,
  };
}

export function useCategoriesPersistence(
  categories: Category[],
  loaded: boolean,
  loadError: string | null,
  switchingRef: { current: boolean },
  skipCategoriesPersist: { current: boolean },
  categoriesChain: { current: Promise<void> },
  setToast: Dispatch<SetStateAction<string | null>>,
) {
  useEffect(() => {
    if (switchingRef.current === true) return;
    if (!loaded || loadError) return;
    if (skipCategoriesPersist.current) {
      skipCategoriesPersist.current = false;
      return;
    }
    categoriesChain.current = categoriesChain.current
      .catch(() => undefined)
      .then(() => saveCategories(categories))
      .catch((err) => {
        console.error("save_categories failed", err);
        setToast("分类保存失败");
      });
  }, [categories, loaded, loadError]);
}
