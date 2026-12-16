import { Fragment } from "react";
import { createPortal } from "react-dom";
import "../lib/context-menu.css";
import type { Category, NoteClipboard } from "./types";

export type MenuState =
  | { kind: "note"; noteId: string; x: number; y: number }
  | { kind: "folder"; categoryId: string | null; x: number; y: number }
  | { kind: "blank"; x: number; y: number };

type MenuItem = {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  action: () => void;
};

const MENU_WIDTH = 150;
const MENU_ITEM_HEIGHT = 30;
const MENU_SEPARATOR_HEIGHT = 11;

type Props = {
  menu: MenuState;
  categories: Category[];
  clipboard: NoteClipboard | null;
  onCopyNote: (id: string) => void;
  onCutNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onCopyNotePath: (id: string) => void;
  onCreateNote: (categoryId: string | null) => void;
  onCreateCategory: () => { id: string; name: string };
  onBeginRename: (category: { id: string; name: string }) => void;
  onPasteToCategory: (categoryId: string | null) => void;
  onDeleteCategory: (id: string) => void;
  onScrollToEnd: () => void;
  onDismiss: () => void;
  onExpandFolder: (categoryId: string | null) => void;
};

export function TreeContextMenu({
  menu,
  categories,
  clipboard,
  onCopyNote,
  onCutNote,
  onDeleteNote,
  onCopyNotePath,
  onCreateNote,
  onCreateCategory,
  onBeginRename,
  onPasteToCategory,
  onDeleteCategory,
  onScrollToEnd,
  onDismiss,
  onExpandFolder,
}: Props) {
  let menuItems: MenuItem[] = [];
  if (menu.kind === "note") {
    const noteId = menu.noteId;
    menuItems = [
      {
        label: "复制",
        action: () => onCopyNote(noteId),
      },
      {
        label: "剪切",
        action: () => onCutNote(noteId),
      },
      {
        label: "复制路径",
        action: () => onCopyNotePath(noteId),
      },
      {
        label: "删除",
        danger: true,
        separatorBefore: true,
        action: () => onDeleteNote(noteId),
      },
    ];
  } else if (menu.kind === "folder") {
    const categoryId = menu.categoryId;
    menuItems = [{ label: "新建笔记", action: () => onCreateNote(categoryId) }];
    if (categoryId !== null) {
      menuItems.push({
        label: "重命名",
        action: () => {
          const category = categories.find((item) => item.id === categoryId);
          if (!category) return;
          onBeginRename(category);
        },
      });
    }
    menuItems.push({
      label: "粘贴",
      disabled: !clipboard,
      action: () => onPasteToCategory(categoryId),
    });
    if (categoryId !== null) {
      menuItems.push({
        label: "删除",
        danger: true,
        separatorBefore: true,
        action: () => onDeleteCategory(categoryId),
      });
    }
  } else if (menu.kind === "blank") {
    menuItems = [
      {
        label: "新建笔记",
        action: () => {
          onCreateNote(null);
          onScrollToEnd();
        },
      },
      {
        label: "新建分类",
        action: () => {
          const created = onCreateCategory();
          onBeginRename(created);
          onScrollToEnd();
        },
      },
    ];
  }

  const separators = menuItems.filter((item) => item.separatorBefore).length;
  const menuHeight =
    menuItems.length * MENU_ITEM_HEIGHT + separators * MENU_SEPARATOR_HEIGHT + 12;
  const menuLeft = Math.min(
    menu.x,
    Math.max(8, window.innerWidth - MENU_WIDTH - 8),
  );
  const menuTop = Math.min(
    menu.y,
    Math.max(8, window.innerHeight - menuHeight - 8),
  );

  return createPortal(
    <div
      className="ctx-menu"
      style={{ left: menuLeft, top: menuTop, width: MENU_WIDTH }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {menuItems.map((item) => (
        <Fragment key={item.label}>
          {item.separatorBefore && <div className="ctx-separator" role="separator" />}
          <button
            className={`ctx-item${item.danger ? " danger" : ""}`}
            disabled={item.disabled}
            onClick={() => {
              onDismiss();
              if (item.disabled) return;
              item.action();
              if (menu.kind === "folder") {
                onExpandFolder(menu.categoryId);
              }
            }}
          >
            {item.label}
          </button>
        </Fragment>
      ))}
    </div>,
    document.body,
  );
}
