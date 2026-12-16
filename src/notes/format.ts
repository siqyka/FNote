import type { Note } from "./types";

export function formatTime(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) {
    return `今天 ${hh}:${mm}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return `昨天 ${hh}:${mm}`;
  }
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function truncateChars(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max).join("")}...`;
}

export function snippetOf(note: Note): string {
  const firstLine =
    note.body
      .split(/\r?\n/)
      .find((line) => line.trim().length > 0) ?? "";
  const text = firstLine.replace(/\s+/g, " ").trim();
  if (!text) return "（空笔记）";
  return truncateChars(text, 15);
}

export function titlePreview(note: Note): string {
  const title = note.title.trim();
  if (!title) return "无标题";
  return truncateChars(title, 10);
}
