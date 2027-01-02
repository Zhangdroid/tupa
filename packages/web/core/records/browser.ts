import { hasStandIn } from '@tupa/account/demo/connect';
import { reportProblem } from '@tupa/account/problems';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import type { Reply, Request } from './leader.worker';
import { emptySnapshot, type PersonalRecords, type RecordStore, type Snapshot } from './types';

type Call = Extract<Request, { kind: 'call' }>['method'];

/**
 * Records kept in this browser's private file system. Several tabs can be open: one of them holds
 * the database and serves the others, and another takes over when it closes.
 */
export function browserStore(options: {
  user: { id: string; zoneId: string };
  /** The record type of a zone header, such as `tupa.trip`. It finds the zones of this app. */
  directory: string;
  /** What the app declared, to check edits before they are kept. */
  types?: AppDeclarationInput['types'] | undefined;
  personal?: PersonalRecords | undefined;
}): RecordStore {
  const name = `tupa.${options.directory}.${options.user.id}`;
  const tab = crypto.randomUUID();
  const channel = new BroadcastChannel(name);
  let worker: Worker;
  const listeners = new Set<() => void>();
  const waiting = new Map<
    string,
    { resolve: (value: never) => void; reject: (e: Error) => void }
  >();
  let snapshot: Snapshot = emptySnapshot;
  let leader: string | undefined;

  channel.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data.kind === 'snapshot') {
      if (leader && leader !== data.leader) {
        // The previous tab closed. An edit it did not confirm may or may not be saved, so say so
        // instead of repeating it. The new snapshot shows what was kept.
        for (const { reject } of waiting.values()) reject(Error('interrupted'));
        waiting.clear();
      }
      leader = data.leader;
      snapshot = data.snapshot;
      for (const listener of listeners) listener();
    } else if (data.kind === 'answer' && data.tab === tab) {
      const call = waiting.get(data.id);
      waiting.delete(data.id);
      if ('error' in data) call?.reject(Error(data.error));
      else call?.resolve(data.result as never);
    }
  };
  const send = (request: Request) => channel.postMessage(request);
  const call = <T>(method: Call, ...args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      const id = crypto.randomUUID();
      waiting.set(id, { resolve, reject });
      send({ kind: 'call', tab, id, method, args });
    });
  // The leading tab may be another one, which cannot see whether anyone looks at this one.
  const watch = () => {
    if (document.visibilityState === 'visible') send({ kind: 'watching' });
  };
  const watcher = setInterval(watch, 20_000);
  const poke = () => {
    watch();
    if (document.visibilityState === 'visible' && leader) void call('sync').catch(() => {});
  };
  addEventListener('online', poke);
  document.addEventListener('visibilitychange', poke);

  const start = () => {
    worker = new Worker(new URL('./leader.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = (event) => {
      reportProblem(event, 'crash');
      // Said here, so the page does not hear of it a second time.
      event.preventDefault();
      snapshot = { ...snapshot, failed: true };
      for (const { reject } of waiting.values()) reject(Error('storage_unavailable'));
      waiting.clear();
      for (const listener of listeners) listener();
    };
    worker.postMessage({ name, ...options, hasStandIn: hasStandIn() });
    send({ kind: 'hello' });
  };
  // Safari puts a page aside with its workers. One that leads would keep the records from the next
  // page for good, so it ends here and starts again when someone comes back.
  const leave = () => worker.terminate();
  const comeBack = ({ persisted }: PageTransitionEvent) => {
    if (persisted) start();
  };
  addEventListener('pagehide', leave);
  addEventListener('pageshow', comeBack);
  start();

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    createZone: (...args) => call('createZone', ...args),
    write: (...args) => call('write', ...args),
    assetLink: (...args) => call('assetLink', ...args),
    file: (...args) => call('file', ...args),
    thumbnail: (...args) => call('thumbnail', ...args),
    keepThumbnail: (...args) => call('keepThumbnail', ...args),
    pendingRecords: (...args) => call('pendingRecords', ...args),
    recover: (...args) => call('recover', ...args),
    sync: () => call('sync'),
    async close() {
      clearInterval(watcher);
      removeEventListener('online', poke);
      removeEventListener('pagehide', leave);
      removeEventListener('pageshow', comeBack);
      document.removeEventListener('visibilitychange', poke);
      listeners.clear();
      worker.terminate();
      channel.close();
    },
  };
}
