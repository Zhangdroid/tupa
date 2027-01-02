import { isDemo } from '@tupa/account/demo';
import { askStandIn } from '@tupa/account/demo/stand-in';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { TupaClient } from '@tupa/sdk';
import type { OfflineSQLite } from '@tupa/sdk/offline';
import sqlite3InitModule, { type OpfsSAHPoolDatabase } from '@sqlite.org/sqlite-wasm';
import { replicaStore } from './replica';
import type { PersonalRecords, RecordStore, Snapshot } from './types';

export type Request =
  | { kind: 'hello' }
  /** Someone looks at this tab. It says so again and again, because a tab can vanish without a word. */
  | { kind: 'watching' }
  | {
      kind: 'call';
      tab: string;
      id: string;
      method:
        | 'createZone'
        | 'write'
        | 'file'
        | 'assetLink'
        | 'thumbnail'
        | 'keepThumbnail'
        | 'sync'
        | 'pendingRecords'
        | 'recover';
      args: unknown[];
    };
export type Reply =
  | { kind: 'snapshot'; leader: string; snapshot: Snapshot }
  | { kind: 'answer'; tab: string; id: string; result: unknown }
  | { kind: 'answer'; tab: string; id: string; error: string };

interface Start {
  name: string;
  directory: string;
  types?: AppDeclarationInput['types'];
  personal?: PersonalRecords;
  user: { id: string; zoneId: string };
  /** The demo in a browser without service workers has its server in another worker. */
  hasStandIn?: boolean;
}

const keepsFiles = () =>
  Promise.resolve(navigator.storage?.getDirectory?.()).then(Boolean, () => false);

async function openDatabase(name: string): Promise<OfflineSQLite> {
  const sqlite = await sqlite3InitModule();
  let db: OpfsSAHPoolDatabase | InstanceType<typeof sqlite.oo1.DB>;
  for (let attempt = 0; ; attempt++) {
    try {
      const pool = await sqlite.installOpfsSAHPoolVfs({ name, directory: `/${name}` });
      db = new pool.OpfsSAHPoolDb('/records.sqlite');
      // Only the leading tab opens these files. So what was read stays true, and the journal can stay
      // where it is. Each change is still on the disk before anyone hears that it was kept.
      db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=PERSIST;');
      break;
    } catch (error) {
      // A tab that has just closed can hold its files for a moment. A browser that keeps none says so
      // at once.
      if (attempt >= 5 || (isDemo && !(await keepsFiles()))) {
        if (!isDemo) throw error;
        // A private window may refuse files. The demo then forgets this copy with the tab.
        db = new sqlite.oo1.DB(':memory:');
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
  return {
    exec: (sql) => void db.exec(sql),
    run: (sql, ...bind) => void db.exec({ sql, bind }),
    all: (sql, ...bind) => db.selectObjects(sql, bind),
  };
}

/** How long it holds that someone looks at a tab. The tabs say it every 20 seconds, see `browser.ts`. */
const holds = 50_000;

async function lead({ name, directory, types, personal, user }: Start, channel: BroadcastChannel) {
  const leader = crypto.randomUUID();
  // The sign-in is a cookie shared by every Tupa app on this server.
  const client: TupaClient = new TupaClient(
    location.origin,
    undefined,
    (url, init) => fetch(url, init),
    async () => {
      const session = await client.deviceSession();
      // Someone else has signed in since. Never send this person's edits with that access.
      if (session.zoneId !== user.zoneId) throw Error('account_changed');
      return session;
    },
  );
  let watched = Date.now();
  const store: RecordStore = replicaStore({
    db: await openDatabase(name),
    client,
    account: { origin: location.origin, accountId: user.id },
    directory,
    types,
    ...(personal && { personal: { ...personal, home: user.zoneId } }),
    isWatched: () => Date.now() - watched < holds,
  });
  const reply = (message: Reply) => channel.postMessage(message);
  const publish = () => reply({ kind: 'snapshot', leader, snapshot: store.getSnapshot() });

  channel.onmessage = async ({ data }: MessageEvent<Request>) => {
    if (data.kind === 'hello') return publish();
    if (data.kind === 'watching') watched = Date.now();
    if (data.kind !== 'call') return;
    const { tab, id, method, args } = data;
    try {
      const run = store[method] as (...args: unknown[]) => Promise<unknown>;
      reply({ kind: 'answer', tab, id, result: await run(...args) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'failed';
      reply({ kind: 'answer', tab, id, error: message });
    }
  };
  store.subscribe(publish);
  publish();
}

self.onmessage = ({ data }: MessageEvent<Start>) => {
  if (isDemo && data.hasStandIn) void askStandIn();
  const channel = new BroadcastChannel(data.name);
  // Held until this tab closes. The browser then hands it to the next tab in line.
  void navigator.locks.request(data.name, async () => {
    try {
      await lead(data, channel);
    } catch (error) {
      // Let the page report it instead of waiting forever.
      setTimeout(() => {
        throw error;
      });
      return;
    }
    await new Promise(() => {});
  });
};
