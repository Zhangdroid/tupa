import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface OpenSheet {
  open: boolean;
  onClose: () => void;
  /** Shows the form again as it was left, for a while after it closed. */
  onReopen?: () => void;
}
interface Entry<T> {
  value: T;
  key: number;
  sheet: OpenSheet;
}

/** Longer than the message that offers to bring a form back. */
const KEPT_MS = 8000;

/**
 * The sheets of an app. Each one stays mounted while it slides away and a little longer, so another
 * one can already rise in its place and a form closed by mistake can come back.
 */
export function useSheetStack<T>() {
  const [all, setAll] = useState<{ value: T; key: number; open: boolean }[]>([]);
  const last = useRef(0);
  const show = useCallback((value: T) => {
    const key = ++last.current;
    setAll((before) => [
      ...before.map((one) => (one.open ? { ...one, open: false } : one)),
      { value, key, open: true },
    ]);
  }, []);
  const turn = useCallback((key: number, open: boolean) => {
    setAll((before) =>
      before.map((one) =>
        one.key === key ? { ...one, open } : open ? { ...one, open: false } : one,
      ),
    );
  }, []);
  useEffect(() => {
    if (all.every(({ open }) => open)) return;
    const timer = setTimeout(() => setAll((now) => now.filter(({ open }) => open)), KEPT_MS);
    return () => clearTimeout(timer);
  }, [all]);
  const entries = useMemo<Entry<T>[]>(
    () =>
      all.map(({ value, key, open }) => ({
        value,
        key,
        sheet: { open, onClose: () => turn(key, false), onReopen: () => turn(key, true) },
      })),
    [all, turn],
  );
  return { entries, show, isOpen: all.some(({ open }) => open) };
}
