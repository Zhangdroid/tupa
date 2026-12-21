import { requireThat, type DB } from '../core/platform';

export interface ChangeHints {
  wake(zone: string): void;
  wait(zone: string, cursor: number, waitMs: number, signal: AbortSignal): Promise<boolean>;
}

type Zone = {
  subscribers: number;
  sleepers: Set<() => void>;
  nextProbe: number;
  latest: number;
};

async function pause(group: Zone, duration: number, signal: AbortSignal) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const wake = () => resolve();
  const timer = setTimeout(wake, duration);
  group.sleepers.add(wake);
  signal.addEventListener('abort', wake, { once: true });
  try {
    await promise;
  } finally {
    clearTimeout(timer);
    group.sleepers.delete(wake);
    signal.removeEventListener('abort', wake);
  }
}

// Each request owns its timer and cancellation. Devices waiting in one host
// share a fallback probe per zone, without sharing credentials or record data.
export function localHints(head: (zone: string) => Promise<number>, interval = 2000): ChangeHints {
  const active = new Map<string, Zone>();
  return {
    wake(zone) {
      const group = active.get(zone);
      if (!group) return;
      group.nextProbe = 0;
      for (const wake of group.sleepers) wake();
    },
    async wait(zone, cursor, waitMs, signal) {
      requireThat(!signal.aborted, 499, 'watch_cancelled');
      const deadline = Date.now() + waitMs;
      const group = active.get(zone) ?? {
        subscribers: 0,
        sleepers: new Set<() => void>(),
        nextProbe: 0,
        latest: 0,
      };
      active.set(zone, group);
      group.subscribers++;
      try {
        let first = true;
        for (;;) {
          requireThat(!signal.aborted, 499, 'watch_cancelled');
          const now = Date.now();
          const expired = now >= deadline;
          if (first || expired || now >= group.nextProbe) {
            // Reserve this probe before yielding. A write during the read resets
            // nextProbe, so it cannot slip between subscribing and sleeping.
            first = false;
            group.nextProbe = now + interval;
            const latest = await head(zone);
            requireThat(!signal.aborted, 499, 'watch_cancelled');
            if (latest > group.latest) {
              group.latest = latest;
              for (const wake of group.sleepers) wake();
            }
          }
          if (group.latest > cursor) return true;
          if (expired) return false;
          const delay = Math.min(group.nextProbe, deadline) - Date.now();
          if (delay > 0) await pause(group, delay, signal);
        }
      } finally {
        if (!--group.subscribers) active.delete(zone);
      }
    },
  };
}

const databases = new WeakMap<DB, ChangeHints>();
export function changeHints(db: DB) {
  let hints = databases.get(db);
  if (!hints) {
    hints = localHints(async (zone) => {
      const [row] = await db.all<{ seq: number }>(
        'SELECT coalesce(max(seq),0) AS seq FROM changes WHERE zone=?',
        zone,
      );
      return row!.seq;
    });
    databases.set(db, hints);
  }
  return hints;
}
