import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { frontendReady } from "../app/runtime-api";
import { loadCategories } from "../categories/api";
import type { Category } from "../categories/types";
import { sortCategories } from "../categories/useCategories";
import { loadNotes } from "../notes/api";
import type { SaveState } from "../notes/useNotePersistence";
import { sortNotes } from "../notes/useNotes";
import type { Note } from "../notes/types";
import { getDataDirInfo, getHotkeyState, getViewMode } from "../settings/api";
import type { ViewMode } from "../settings/types";

export type InitialLoadDeps = {
  setNotes: Dispatch<SetStateAction<Note[]>>;
  setCategories: Dispatch<SetStateAction<Category[]>>;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setHotkeyValue: Dispatch<SetStateAction<string>>;
  setHotkeyError: Dispatch<SetStateAction<string | null>>;
  setDataDir: Dispatch<SetStateAction<string>>;
  setDataDirIsDefault: Dispatch<SetStateAction<boolean>>;
  setViewModeState: Dispatch<SetStateAction<ViewMode>>;
  confirmedViewModeRef: { current: ViewMode };
  setSaveState: Dispatch<SetStateAction<SaveState>>;
  skipPersist: { current: boolean };
  skipCategoriesPersist: { current: boolean };
};

export function useInitialLoad({
  setNotes,
  setCategories,
  setSelectedId,
  setHotkeyValue,
  setHotkeyError,
  setDataDir,
  setDataDirIsDefault,
  setViewModeState,
  confirmedViewModeRef,
  setSaveState,
  skipPersist,
  skipCategoriesPersist,
}: InitialLoadDeps) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedNotes, hotkeyInfo, dirInfo, loadedCategories, mode] =
          await Promise.all([
          loadNotes(),
          getHotkeyState(),
          getDataDirInfo(),
          loadCategories(),
          getViewMode(),
        ]);
        if (cancelled) return;
        const sorted = sortNotes(loadedNotes);
        skipPersist.current = true;
        skipCategoriesPersist.current = true;
        setNotes(sorted);
        setCategories(sortCategories(loadedCategories));
        setSelectedId(sorted[0]?.id ?? null);
        setHotkeyValue(hotkeyInfo.hotkey);
        setHotkeyError(hotkeyInfo.error);
        setDataDir(dirInfo.dir);
        setDataDirIsDefault(dirInfo.is_default);
        setViewModeState(mode);
        confirmedViewModeRef.current = mode;
        setSaveState("saved");
        setLoaded(true);
        void frontendReady().catch((err) => {
          console.error("frontend_ready failed", err);
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(String(err));
        setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { loaded, loadError };
}
