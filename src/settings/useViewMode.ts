import { useCallback, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { setViewMode as saveViewMode } from "./api";
import type { ViewMode } from "./types";

export function useViewMode(
  setToast: Dispatch<SetStateAction<string | null>>,
) {
  const [viewMode, setViewModeState] = useState<ViewMode>("list");
  const viewModeRequestRef = useRef(0);
  const confirmedViewModeRef = useRef<ViewMode>("list");

  const changeViewMode = useCallback(async (next: ViewMode) => {
    const requestId = ++viewModeRequestRef.current;
    setViewModeState(next);
    try {
      const saved = await saveViewMode(next);
      if (requestId !== viewModeRequestRef.current) return;
      confirmedViewModeRef.current = saved;
      setViewModeState(saved);
    } catch (err) {
      console.error("set_view_mode failed", err);
      if (requestId !== viewModeRequestRef.current) return;
      setViewModeState(confirmedViewModeRef.current);
      setToast("保存侧栏模式失败");
    }
  }, []);

  return {
    viewMode,
    setViewModeState,
    confirmedViewModeRef,
    changeViewMode,
  };
}
