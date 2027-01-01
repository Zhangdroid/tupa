import { useEffect, useRef } from 'react';
import { dueSince } from '../core/brief';
import type { Line } from '../core/model';

/** Whether this device may remind. `denied` also where a browser cannot. */
export const reminding = (): NotificationPermission =>
  typeof Notification === 'undefined' ? 'denied' : Notification.permission;
export const askToRemind = () => Notification.requestPermission();

/**
 * Says it when the time of a thing comes, for as long as the page is open somewhere. A page that is
 * closed cannot, which is why the form says so before it asks.
 */
export function useReminders(
  lines: readonly Line[],
  day: string,
  clock: string,
  about: (line: Line) => string,
) {
  const last = useRef({ day, clock });
  useEffect(() => {
    const now = { day, clock };
    const due = dueSince(lines, last.current, now);
    last.current = now;
    if (reminding() !== 'granted') return;
    for (const line of due) {
      // Two open pages say it once.
      const options = { body: about(line), tag: `${line.key} ${day}` };
      try {
        const note = new Notification(line.title, options);
        note.onclick = () => {
          window.focus();
          note.close();
        };
      } catch {
        // Android only lets the part of the page that works offline say it.
        void navigator.serviceWorker?.ready.then((worker) =>
          worker.showNotification(line.title, options),
        );
      }
    }
  }, [lines, day, clock, about]);
}
