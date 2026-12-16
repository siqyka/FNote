const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
  "MetaLeft",
  "MetaRight",
]);

export function formatHotkey(hotkey: string): string[] {
  const names: Record<string, string> = {
    control: "Ctrl",
    ctrl: "Ctrl",
    alt: "Alt",
    shift: "Shift",
    super: "Win",
    cmd: "Win",
    command: "Win",
  };
  return hotkey
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((key) => {
      const lower = key.toLowerCase();
      if (names[lower]) return names[lower];
      if (/^key[a-z]$/i.test(key)) return key.slice(3).toUpperCase();
      if (/^digit\d$/i.test(key)) return key.slice(5);
      return key;
    });
}

export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (MODIFIER_CODES.has(event.code)) return null;
  if (event.code === "Escape" || event.code === "Tab") return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Super");
  if (parts.length === 0) return null;
  parts.push(event.code);
  return parts.join("+");
}
