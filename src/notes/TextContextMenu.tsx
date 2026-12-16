import { createPortal } from "react-dom";
import { Fragment } from "react";
import "../lib/context-menu.css";

export type TextMenuItem = {
  label: string;
  disabled?: boolean;
  separatorBefore?: boolean;
  action: () => void;
};

type Props = {
  x: number;
  y: number;
  items: TextMenuItem[];
  onDismiss: () => void;
};

const MENU_WIDTH = 150;
const MENU_ITEM_HEIGHT = 30;
const MENU_SEPARATOR_HEIGHT = 11;

export function TextContextMenu({ x, y, items, onDismiss }: Props) {
  const separators = items.filter((item) => item.separatorBefore).length;
  const menuHeight =
    items.length * MENU_ITEM_HEIGHT + separators * MENU_SEPARATOR_HEIGHT + 12;
  const menuLeft = Math.min(
    x,
    Math.max(8, window.innerWidth - MENU_WIDTH - 8),
  );
  const menuTop = Math.min(
    y,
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
      {items.map((item) => (
        <Fragment key={item.label}>
          {item.separatorBefore && <div className="ctx-separator" role="separator" />}
          <button
            className="ctx-item"
            disabled={item.disabled}
            onClick={() => {
              onDismiss();
              if (item.disabled) return;
              item.action();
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
