import { useCallback, useState } from "react";
import { setHotkey } from "./api";

export function useHotkey() {
  const [hotkey, setHotkeyValue] = useState("Alt+Space");
  const [hotkeyError, setHotkeyError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const applyHotkey = useCallback(async (combo: string) => {
    try {
      const result = await setHotkey(combo);
      setHotkeyValue(result.hotkey);
      setHotkeyError(result.error);
    } catch (err) {
      setHotkeyError(String(err));
    } finally {
      setRecording(false);
    }
  }, []);

  return {
    hotkey,
    hotkeyError,
    recording,
    setRecording,
    setHotkeyValue,
    setHotkeyError,
    applyHotkey,
  };
}
