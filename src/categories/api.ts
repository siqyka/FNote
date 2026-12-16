import { invokeCommand, isTauriRuntime } from "../lib/runtime";
import type { Category } from "./types";

const LOCAL_CATEGORIES_KEY = "fnote.categories";

export async function loadCategories(): Promise<Category[]> {
  if (isTauriRuntime) {
    return invokeCommand<Category[]>("load_categories");
  }
  const raw = window.localStorage.getItem(LOCAL_CATEGORIES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Category[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCategories(categories: Category[]): Promise<void> {
  if (isTauriRuntime) {
    await invokeCommand<void>("save_categories", { categories });
    return;
  }
  window.localStorage.setItem(LOCAL_CATEGORIES_KEY, JSON.stringify(categories));
}
