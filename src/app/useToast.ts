import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  return { toast, setToast };
}

export function useToastAutoDismiss(
  toast: string | null,
  setToast: Dispatch<SetStateAction<string | null>>,
) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);
}
