import { useEffect } from 'react';

/** After this long without a turned page nobody is reading any more. */
const patience = 10 * 60_000;

/** Keeps the screen on while someone reads. A new `sign` says that they still do. */
export function useAwake(sign: unknown) {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let isOver = false;
    const hold = () => {
      if (document.visibilityState !== 'visible' || isOver) return;
      navigator.wakeLock.request('screen').then(
        (next) => {
          if (isOver) void next.release();
          else lock = next;
        },
        // A device that saves power may refuse.
        () => {},
      );
    };
    const release = () => {
      isOver = true;
      void lock?.release();
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    const timer = setTimeout(release, patience);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hold);
      release();
    };
  }, [sign]);
}
