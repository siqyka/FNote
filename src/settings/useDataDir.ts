import { useCallback, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Category } from "../categories/types";
import type { RetryState, SaveState } from "../notes/useNotePersistence";
import type { Note } from "../notes/types";
import { pickDataDir, setDataDir as setDataDirConfig } from "./api";
import type { DataDirInfo } from "./types";

type DataDirDeps = {
  switchingRef: { current: boolean };
  retryRef: { current: RetryState };
  saveChain: { current: Promise<void> };
  categoriesChain: { current: Promise<void> };
  skipPersist: { current: boolean };
  skipCategoriesPersist: { current: boolean };
  setNotes: Dispatch<SetStateAction<Note[]>>;
  setCategories: Dispatch<SetStateAction<Category[]>>;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setConfirmDelete: Dispatch<SetStateAction<boolean>>;
  setSaveState: Dispatch<SetStateAction<SaveState>>;
  loadNotes: () => Promise<Note[]>;
  loadCategories: () => Promise<Category[]>;
  sortNotes: (list: Note[]) => Note[];
  sortCategories: (list: Category[]) => Category[];
};

export function useDataDir({
  switchingRef,
  retryRef,
  saveChain,
  categoriesChain,
  skipPersist,
  skipCategoriesPersist,
  setNotes,
  setCategories,
  setSelectedId,
  setConfirmDelete,
  setSaveState,
  loadNotes,
  loadCategories,
  sortNotes,
  sortCategories,
}: DataDirDeps) {
  const [dataDir, setDataDir] = useState("");
  const [dataDirIsDefault, setDataDirIsDefault] = useState(true);
  const [dataDirError, setDataDirError] = useState<string | null>(null);
  const [dataDirNotice, setDataDirNotice] = useState<string | null>(null);
  const [dataDirBusy, setDataDirBusy] = useState(false);

  const applyDataDir = useCallback(async (path: string | null) => {
    switchingRef.current = true;
    const retry = retryRef.current;
    if (retry.timer !== null) {
      window.clearTimeout(retry.timer);
      retry.timer = null;
    }
    retry.count = 0;
    retry.notes = null;
    setDataDirError(null);
    setDataDirNotice(null);
    setDataDirBusy(true);
    let info: DataDirInfo | null = null;
    try {
      await Promise.all([
        saveChain.current.catch(() => undefined),
        categoriesChain.current.catch(() => undefined),
      ]);
      info = await setDataDirConfig(path);
      setDataDir(info.dir);
      setDataDirIsDefault(info.is_default);
      setDataDirNotice(info.notice ?? null);
      const [freshNotes, freshCategories] = await Promise.all([
        loadNotes(),
        loadCategories(),
      ]);
      skipPersist.current = true;
      skipCategoriesPersist.current = true;
      const fresh = sortNotes(freshNotes);
      setNotes(fresh);
      setCategories(sortCategories(freshCategories));
      setSelectedId(fresh[0]?.id ?? null);
      setConfirmDelete(false);
      setSaveState("saved");
    } catch (err) {
      if (info !== null) {
        skipPersist.current = true;
        skipCategoriesPersist.current = true;
        setDataDir(info.dir);
        setDataDirIsDefault(info.is_default);
        setNotes([]);
        setCategories([]);
        setSelectedId(null);
        setDataDirError(
          `目录已切换但笔记加载失败，请检查目标文件夹：${String(err)}`,
        );
      } else {
        setDataDirError(String(err));
      }
    } finally {
      switchingRef.current = false;
      setDataDirBusy(false);
    }
  }, []);

  const chooseDataDir = useCallback(async () => {
    setDataDirError(null);
    setDataDirNotice(null);
    try {
      const picked = await pickDataDir(dataDir);
      if (picked) await applyDataDir(picked);
    } catch (err) {
      setDataDirError(String(err));
    }
  }, [applyDataDir, dataDir]);

  return {
    dataDir,
    setDataDir,
    dataDirIsDefault,
    setDataDirIsDefault,
    dataDirError,
    dataDirNotice,
    dataDirBusy,
    applyDataDir,
    chooseDataDir,
  };
}
