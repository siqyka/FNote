import { invokeCommand, isTauriRuntime } from "../lib/runtime";
import type { Note } from "./types";

const LOCAL_KEY = "fnote.notes";

function normalizeNote(raw: Partial<Note>): Note {
  return {
    id: String(raw.id ?? ""),
    title: String(raw.title ?? ""),
    body: String(raw.body ?? ""),
    pinned: Boolean(raw.pinned),
    created_at: Number(raw.created_at ?? 0),
    updated_at: Number(raw.updated_at ?? 0),
    category_id: typeof raw.category_id === "string" ? raw.category_id : null,
    order: typeof raw.order === "number" ? raw.order : 0,
  };
}

/** Sample content for UI preview in a plain browser (`/?demo=1`). */
function demoNotes(): Note[] {
  const now = Date.now();
  const minute = 60_000;
  return [
    {
      id: "demo-welcome",
      title: "欢迎使用 FNote",
      body: "按 Alt + Space 随时呼出或隐藏窗口。\n所有内容都会自动保存在本机，不需要手动点保存。",
      pinned: true,
      created_at: now - 30 * minute,
      updated_at: now - 2 * minute,
      category_id: null,
      order: 0,
    },
    {
      id: "demo-todo",
      title: "待办",
      body: "- 周五前整理会议纪要\n- 回复设计稿意见\n- 续订域名",
      pinned: false,
      created_at: now - 3 * 60 * minute,
      updated_at: now - 12 * minute,
      category_id: null,
      order: 1,
    },
    {
      id: "demo-idea",
      title: "灵感碎片",
      body: "把便签做得像抽屉：需要时拉开，用完就收起。",
      pinned: false,
      created_at: now - 26 * 60 * minute,
      updated_at: now - 26 * 60 * minute,
      category_id: null,
      order: 2,
    },
    {
      id: "demo-reading",
      title: "读书摘记",
      body: "“慢慢来，比较快。”——把复杂的事拆小，再一件件做完。",
      pinned: false,
      created_at: now - 3 * 24 * 60 * minute,
      updated_at: now - 3 * 24 * 60 * minute,
      category_id: null,
      order: 3,
    },
  ];
}

export async function loadNotes(): Promise<Note[]> {
  if (isTauriRuntime) {
    const list = await invokeCommand<Note[]>("load_notes");
    return list.map(normalizeNote);
  }
  const raw = window.localStorage.getItem(LOCAL_KEY);
  if (!raw) {
    if (new URLSearchParams(window.location.search).has("demo")) {
      return demoNotes();
    }
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Note>[];
    return Array.isArray(parsed) ? parsed.map(normalizeNote) : [];
  } catch {
    return [];
  }
}

export async function saveNotes(notes: Note[]): Promise<void> {
  if (isTauriRuntime) {
    await invokeCommand<void>("save_notes", { notes });
    return;
  }
  window.localStorage.setItem(LOCAL_KEY, JSON.stringify(notes));
}

export async function noteTxtPath(id: string): Promise<string> {
  if (!isTauriRuntime) {
    throw new Error("仅桌面版支持复制笔记文件路径");
  }
  return invokeCommand<string>("note_txt_path", { id });
}
