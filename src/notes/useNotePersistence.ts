import { useCallback, useEffect, useRef, useState } from "react";
import { saveNotes } from "./api";
import type { Note } from "./types";

export type SaveState = "idle" | "saving" | "saved" | "error";
const SAVE_RETRY_DELAY_MS = 1500;
const SAVE_MAX_RETRIES = 3;

export type RetryState = {
  timer: number | null;
  count: number;
  notes: Note[] | null;
  version: number;
};

export function useNotePersistence() {
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const switchingRef = useRef(false);
  const skipPersist = useRef(false);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);
  const retryRef = useRef<RetryState>({
    timer: null,
    count: 0,
    notes: null,
    version: 0,
  });

  const scheduleSaveRetry = useCallback(function scheduleSaveRetry(
    snapshot: Note[],
    version: number,
  ): void {
    const retry = retryRef.current;
    if (retry.version !== version || switchingRef.current === true) return;
    retry.notes = snapshot;
    if (retry.timer !== null || retry.count >= SAVE_MAX_RETRIES) return;
    retry.count += 1;
    retry.timer = window.setTimeout(() => {
      retry.timer = null;
      if (
        retry.version !== version ||
        retry.notes !== snapshot ||
        switchingRef.current === true
      ) {
        return;
      }
      saveChain.current = saveChain.current
        .catch(() => undefined)
        .then(() => saveNotes(snapshot))
        .then(() => {
          if (retry.version !== version) return;
          retry.count = 0;
          retry.notes = null;
          if (pendingSaves.current === 0) setSaveState("saved");
        })
        .catch((err) => {
          if (retry.version !== version) return;
          console.error("save_notes retry failed", err);
          setSaveState("error");
          scheduleSaveRetry(snapshot, version);
        });
    }, SAVE_RETRY_DELAY_MS);
  }, []);

  const persist = useCallback(
    (next: Note[]) => {
      if (switchingRef.current === true) return;
      const retry = retryRef.current;
      if (retry.timer !== null) {
        window.clearTimeout(retry.timer);
        retry.timer = null;
      }
      retry.count = 0;
      retry.notes = null;
      retry.version += 1;
      const version = retry.version;
      pendingSaves.current += 1;
      setSaveState("saving");
      saveChain.current = saveChain.current
        .catch(() => undefined)
        .then(() => saveNotes(next))
        .then(() => {
          pendingSaves.current -= 1;
          if (retry.version !== version) return;
          retry.count = 0;
          retry.notes = null;
          if (pendingSaves.current === 0) setSaveState("saved");
        })
        .catch((err) => {
          pendingSaves.current -= 1;
          console.error("save_notes failed", err);
          if (retry.version !== version) return;
          setSaveState("error");
          scheduleSaveRetry(next, version);
        });
    },
    [scheduleSaveRetry],
  );

  return {
    saveState,
    setSaveState,
    switchingRef,
    skipPersist,
    saveChain,
    retryRef,
    persist,
  };
}

export function useNotePersistenceEffects(
  notes: Note[],
  loaded: boolean,
  loadError: string | null,
  persist: (next: Note[]) => void,
  skipPersist: { current: boolean },
  retryRef: { current: RetryState },
) {
  useEffect(
    () => () => {
      if (retryRef.current.timer !== null) {
        window.clearTimeout(retryRef.current.timer);
        retryRef.current.timer = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (!loaded || loadError) return;
    if (skipPersist.current) {
      skipPersist.current = false;
      return;
    }
    persist(notes);
  }, [notes, loaded, loadError, persist]);
}
