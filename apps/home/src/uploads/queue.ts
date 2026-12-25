import type { CloudRecord, Mutation, Payload } from '@tupa/schemas';
import { uuid7 } from '@tupa/sdk/uuid';
import type { UploadStore, Waiting } from './store';

/**
 * `large` is more than the server takes, `unreadable` a file that is gone from the device, and
 * `empty` one without a single byte, such as a scan that went wrong.
 */
export type Reason = 'large' | 'empty' | 'unreadable' | 'refused';
export interface Failure {
  id: string;
  name: string;
  reason: Reason;
}
export interface Uploads {
  /** Of this round, which ends when nothing waits any more. */
  added: number;
  /** Files that were on the server before. */
  known: number;
  /** The name of the last of those. */
  knownName: string | undefined;
  /** The records of the added ones, to take exactly those back. */
  fresh: readonly string[];
  /** What kinds of records those are, to say who can open them. */
  types: readonly string[];
  waiting: number;
  bytes: number;
  failures: readonly Failure[];
  /** Why nothing moves. `offline` goes on by itself. */
  stopped: 'offline' | 'full' | 'signed-out' | undefined;
  /** This device had no room to keep them, so they are lost when the page closes. */
  fragile: boolean;
  /** The largest file that the server takes. */
  limit: number;
  /** Counts everything that has changed on the server, for the lists beside it. */
  changes: number;
}
export const noUploads: Uploads = {
  added: 0,
  known: 0,
  knownName: undefined,
  fresh: [],
  types: [],
  waiting: 0,
  bytes: 0,
  failures: [],
  stopped: undefined,
  fragile: false,
  limit: 0,
  changes: 0,
};

export interface UploadServer {
  /** The largest file that it takes. */
  limit(): Promise<number>;
  /** The record of the same file, also a deleted one. */
  find(source: string): Promise<CloudRecord | undefined>;
  send(file: Blob, hash: string): Promise<void>;
  push(change: Mutation): Promise<void>;
}
export interface UploadParts {
  server: UploadServer;
  store: UploadStore;
  hash: (file: Blob) => Promise<string>;
  describe: (file: Blob, name: string, hash: string) => Promise<{ type: string; payload: Payload }>;
  /** Runs before the record shows up, for a small copy of a photo. It may fail. */
  prepare?: (file: Blob, hash: string, type: string) => Promise<void>;
  /** Runs only when no other tab works on the same file. */
  alone?: (id: string, work: () => Promise<void>) => Promise<void>;
}

const atOnce = 3;
const patience = 3;
const pauses = [3_000, 10_000, 30_000, 60_000];

const statusOf = (error: unknown) =>
  typeof (error as { status?: unknown })?.status === 'number'
    ? (error as { status: number }).status
    : undefined;

/** Sends files one after the other, a few at a time, and keeps each until the server has it. */
export function createUploads({
  server,
  store,
  hash,
  describe,
  prepare,
  alone = (_, work) => work(),
}: UploadParts) {
  let state = noUploads;
  const listeners = new Set<() => void>();
  const set = (next: Partial<Uploads>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  const queue: Waiting[] = [];
  /** Everything that is not finished, with the ones on their way. */
  const open = new Map<string, Waiting>();
  const failed = new Map<string, Waiting>();
  const unsaved = new Set<string>();
  const tries = new Map<string, number>();
  let running = 0;
  let limit: number | undefined;
  let pause = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const count = (more: Partial<Uploads> = {}) => {
    let bytes = 0;
    for (const { file } of open.values()) bytes += file.size;
    set({ waiting: open.size, bytes, fragile: unsaved.size > 0, ...more });
  };

  /** It stops waiting and counts for what it became in one step, or a round would end too early. */
  const leave = async (item: Waiting, became: () => Partial<Uploads>) => {
    await store.remove(item.id).catch(() => {});
    open.delete(item.id);
    unsaved.delete(item.id);
    tries.delete(item.id);
    count(became());
  };
  const added = (record: string, type: string) => () => ({
    added: state.added + 1,
    fresh: [...state.fresh, record],
    types: [...new Set([...state.types, type])],
    changes: state.changes + 1,
  });
  const fail = async (item: Waiting, reason: Reason) => {
    const { id, name } = item;
    if (reason === 'refused') await store.put({ ...item, refused: true }).catch(() => {});
    else await store.remove(id).catch(() => {});
    open.delete(id);
    unsaved.delete(id);
    tries.delete(id);
    failed.set(id, item);
    count({ failures: [...state.failures, { id, name, reason }] });
  };

  async function send(item: Waiting) {
    const { id, op, name, file, folder } = item;
    if (limit === undefined) set({ limit: (limit = await server.limit()) });
    if (file.size > limit) return fail(item, 'large');
    if (!file.size) return fail(item, 'empty');
    let digest: string;
    let record: { type: string; payload: Payload };
    try {
      digest = await hash(file);
      record = await describe(file, name, digest);
    } catch {
      return fail(item, 'unreadable');
    }
    const { type, payload } = record;
    // One name for the same bytes, so that a folder can be added again and only the new ones count.
    const source = `upload:${digest}`;
    const before = await server.find(source);
    if (before && before.id !== id) {
      if (before.deleted) await server.push({ id: before.id, op, deleted: false });
      return leave(
        item,
        before.deleted
          ? added(before.id, before.type)
          : () => ({ known: state.known + 1, knownName: name }),
      );
    }
    await server.send(file, digest);
    await prepare?.(file, digest, type).catch(() => {});
    await server.push({
      id,
      op,
      type,
      source,
      patch: { ...payload, ...(folder ? { folder } : {}) },
    });
    await leave(item, added(id, type));
  }

  const wait = (stopped: 'offline' | 'full' | 'signed-out') => {
    // Several of them fail together, and the first one has said why.
    if (state.stopped) return;
    set({ stopped });
    if (stopped === 'offline')
      timer = setTimeout(resume, pauses[Math.min(pause++, pauses.length - 1)]);
  };

  async function work(item: Waiting) {
    try {
      await alone(item.id, async () => {
        // Another tab may have finished it in the meantime.
        if (!unsaved.has(item.id) && !(await store.has(item.id).catch(() => true))) {
          open.delete(item.id);
          return count({ changes: state.changes + 1 });
        }
        await send(item);
      });
      pause = 0;
    } catch (error) {
      const status = statusOf(error);
      const code = (error as Error).message;
      if (code === 'quota_exceeded') wait('full');
      else if (status === 401 || code === 'account_changed' || code === 'session_changed')
        wait('signed-out');
      else if (status === undefined || status === 429) wait('offline');
      else if (status === 413) return fail(item, 'large');
      else {
        const count = (tries.get(item.id) ?? 0) + 1;
        tries.set(item.id, count);
        // The same file twice in one round. The next look finds the first one.
        const isTwin = code === 'duplicate_source';
        if (count >= patience || (status < 500 && !isTwin)) return fail(item, 'refused');
        if (!isTwin) wait('offline');
      }
      queue.unshift(item);
    }
  }

  function next() {
    while (running < atOnce && queue.length && !state.stopped) {
      running++;
      void work(queue.shift()!).finally(() => {
        running--;
        next();
      });
    }
  }
  function resume() {
    clearTimeout(timer);
    if (state.stopped) set({ stopped: undefined });
    next();
  }

  /** A round that is over makes room for the count of the next one. */
  const begin = () => {
    if (!open.size) set({ added: 0, known: 0, knownName: undefined, fresh: [], types: [] });
  };
  const enter = (items: readonly Waiting[]) => {
    for (const item of items) {
      open.set(item.id, item);
      queue.push(item);
    }
    count();
    next();
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** Goes on with what an earlier visit left behind. */
    async start() {
      const items = await store.all().catch((): Waiting[] => []);
      const left = items.filter(({ id }) => !open.has(id) && !failed.has(id));
      for (const item of left) if (item.refused) failed.set(item.id, item);
      set({
        failures: [
          ...state.failures,
          ...left
            .filter(({ refused }) => refused)
            .map(({ id, name }): Failure => ({ id, name, reason: 'refused' })),
        ],
      });
      const waiting = left.filter(({ refused }) => !refused);
      if (waiting.length) begin();
      enter(waiting);
    },
    async add(files: readonly { name: string; file: Blob; folder?: string }[]) {
      begin();
      const items = files.map(({ name, file, folder }): Waiting => ({
        id: uuid7(),
        op: uuid7(),
        name,
        file,
        ...(folder ? { folder: folder.slice(0, 1024) } : {}),
      }));
      for (const item of items) unsaved.add(item.id);
      // They count at once. Each one starts as soon as this device has its own copy.
      for (const item of items) open.set(item.id, item);
      count({ fragile: false });
      let full = false;
      for (const item of items) {
        if (!full && !(limit !== undefined && item.file.size > limit))
          await store.put(item).then(
            () => unsaved.delete(item.id),
            () => (full = true),
          );
        queue.push(item);
        next();
      }
      count();
    },
    resume,
    /** Puts what a round has added into the bin. What was there before stays. */
    async undo(records: readonly string[]) {
      try {
        for (const id of records) await server.push({ id, op: uuid7(), deleted: true });
      } finally {
        set({ changes: state.changes + 1 });
      }
    },
    /** Some files are only in the memory of this page. */
    atRisk: () => unsaved.size > 0,
    retry() {
      const items = [...failed.values()].map(({ refused: _, ...item }) => item);
      failed.clear();
      set({ failures: [] });
      begin();
      // Without its copy here, the file itself is still at hand.
      for (const item of items) unsaved.add(item.id);
      enter(items);
      for (const item of items)
        void store.put(item).then(
          () => open.has(item.id) && unsaved.delete(item.id) && count(),
          () => {},
        );
    },
    /** Takes the failed ones off the list. The files on the device of the person stay. */
    dismiss() {
      for (const id of failed.keys()) void store.remove(id).catch(() => {});
      failed.clear();
      set({ failures: [] });
    },
    close() {
      clearTimeout(timer);
      queue.length = 0;
      listeners.clear();
    },
  };
}
export type UploadQueue = ReturnType<typeof createUploads>;
