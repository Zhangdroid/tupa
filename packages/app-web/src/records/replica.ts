import type { CloudRecord } from '@tupa/schemas';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { joinedZones, type JoinedZones } from '@tupa/schemas/members';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { OfflineReplica, type OfflineSQLite } from '@tupa/sdk/offline';
import { replicaAccess, restoreReplicaAccess, revokeReplica } from '@tupa/sdk/revocation';
import { historySQL } from './generated/history';
import { syncPlan } from './generated/sync';
import {
  emptySnapshot,
  type NewRecord,
  type RecordStore,
  type Snapshot,
  type SyncState,
} from './types';

export interface ReplicaOptions {
  db: OfflineSQLite;
  client: TupaClient;
  account: { origin: string; accountId: string };
  /** The record type of a zone header, such as `tupa.trip`. It finds the zones of this app. */
  directory: string;
  /** What the app declared. An edit that the server would refuse is refused here at once. */
  types?: AppDeclarationInput['types'] | undefined;
  /** Milliseconds between background syncs. 0 turns them off. */
  interval?: number;
  /** Whether someone looks at the records. Without anyone it asks for no news. */
  isWatched?: () => boolean;
}

/** Which zones belong to someone else, kept on the device for a start without a connection. */
function joinedStore(db: OfflineSQLite, { origin, accountId }: ReplicaOptions['account']) {
  db.exec(`CREATE TABLE IF NOT EXISTS tupa_joined_zones_v1(
    account TEXT PRIMARY KEY, zones TEXT NOT NULL
  )`);
  const account = JSON.stringify([origin, accountId]);
  const [row] = db.all('SELECT zones FROM tupa_joined_zones_v1 WHERE account=?', account);
  let zones: JoinedZones = row ? joinedZones.parse(JSON.parse(String(row.zones))) : {};
  const save = (next: JoinedZones) => {
    db.run(
      'INSERT OR REPLACE INTO tupa_joined_zones_v1 VALUES(?,?)',
      account,
      JSON.stringify(next),
    );
    zones = next;
  };
  return {
    get zones() {
      return zones;
    },
    has: (zoneId: string) => Object.hasOwn(zones, zoneId),
    add(found: JoinedZones) {
      const next = { ...zones, ...found };
      if (JSON.stringify(next) !== JSON.stringify(zones)) save(next);
    },
    remove(zoneId: string) {
      const { [zoneId]: _, ...rest } = zones;
      save(rest);
    },
  };
}

/** How soon it tries again while edits wait for a connection. */
const soon = 10_000;
/** How many zones it fetches at a time, so that a new device does not wait for one after the other. */
const together = 4;

/** Reads and writes the device's own copy, and syncs with the server whenever it can. */
export function replicaStore({
  db,
  client,
  account,
  directory,
  types,
  interval = 30_000,
  isWatched = () => true,
}: ReplicaOptions): RecordStore {
  const zones = new Map<string, OfflineReplica>();
  const listeners = new Set<() => void>();
  const joined = joinedStore(db, account);
  let snapshot: Snapshot = emptySnapshot;
  let running: Promise<void> | undefined;
  let again = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = (zoneId: string) => {
    let replica = zones.get(zoneId);
    if (!replica) {
      replica = new OfflineReplica(db, { ...account, zoneId }, client, types);
      zones.set(zoneId, replica);
    }
    return replica;
  };
  const readAll = () => {
    const records: CloudRecord[] = [];
    for (const replica of zones.values()) {
      let after = '';
      for (;;) {
        const page = replica.list({ after, limit: 200 });
        records.push(...page);
        if (page.length < 200) break;
        after = page.at(-1)!.id;
      }
    }
    return records;
  };
  // Files stay on the device once they were seen, so that a photo is there without a connection.
  db.exec(
    'CREATE TABLE IF NOT EXISTS tupa_app_files_v1 (zone TEXT NOT NULL, hash TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY (zone, hash))',
  );
  const keep = (zoneId: string, hash: string, bytes: ArrayBuffer) =>
    db.run(
      'INSERT OR IGNORE INTO tupa_app_files_v1(zone,hash,body) VALUES(?,?,?)',
      zoneId,
      hash,
      new Uint8Array(bytes),
    );
  /** Writes the record that names the file and keeps the file with it. */
  const withFile = async (
    zoneId: string,
    file: Blob,
    write: (bytes: ArrayBuffer) => Promise<CloudRecord>,
  ) => {
    const bytes = await file.arrayBuffer();
    const record = await write(bytes);
    keep(zoneId, record.payload.assetId as string, bytes);
    return record;
  };
  const add = (replica: OfflineReplica, zoneId: string, { type, payload, file }: NewRecord) =>
    file
      ? withFile(zoneId, file, (bytes) => replica.createWithAsset(type, payload, bytes))
      : replica.create(type, payload);
  let mark = '';
  const profile = JSON.stringify([new URL(account.origin).origin, account.accountId, directory]);
  let lastSync: number | undefined;
  try {
    db.exec(historySQL.create);
    const [saved] = db.all(historySQL.read, profile);
    if (saved) lastSync = Number(saved.success);
  } catch {
    // A missing timestamp must not prevent opening the queue.
  }
  const publish = (
    sync: SyncState,
    blockedBy: Snapshot['blockedBy'] = sync === 'blocked' ? snapshot.blockedBy : undefined,
  ) => {
    if (closed) return;
    const states = [...zones].map(([zoneId, replica]) => ({ zoneId, ...replica.status() }));
    const next = JSON.stringify([states, joined.zones]);
    // An idle poll changes nothing, so keep the same array and skip a render of every screen.
    const records = snapshot.ready && next === mark ? snapshot.records : readAll();
    mark = next;
    const pending = states.reduce((sum, state) => sum + state.pending, 0);
    if (
      snapshot.ready &&
      records === snapshot.records &&
      sync === snapshot.sync &&
      blockedBy === snapshot.blockedBy &&
      pending === snapshot.pending
    )
      return;
    snapshot = { records, zones: joined.zones, pending, sync, ready: true, lastSync, blockedBy };
    for (const listener of listeners) listener();
  };

  /** Zones whose last sync did not get through. */
  const troubled = new Set<string>();
  /** Finds the zones of this app, and says where the server has got to in each. */
  const discover = async () => {
    let after: string | undefined;
    let latest: Record<string, number> = {};
    const listed = new Set<string>();
    let complete = true;
    do {
      const page = await client.ownedRecords(directory, {
        limit: 30,
        shared: true,
        ...(after === undefined ? {} : { after }),
      });
      // Kept before the first record arrives, so that it never looks like a zone of this person.
      if (!page.zones) complete = false;
      for (const id of Object.keys(page.zones ?? {})) listed.add(id);
      joined.add(page.zones ?? {});
      latest = { ...latest, ...page.latest };
      for (const { zoneId } of page.items) {
        const scope = { ...account, zoneId };
        // Only fresh membership may reopen a previously revoked queue.
        if (!page.zones?.[zoneId] && replicaAccess(db, scope) !== 'active') continue;
        // They were removed and joined again.
        if (replicaAccess(db, scope) === 'cleanup')
          await revokeReplica(db, scope, async () => {
            db.run('DELETE FROM tupa_app_files_v1 WHERE zone=?', zoneId);
          });
        if (replicaAccess(db, scope) === 'locked')
          await restoreReplicaAccess(db, scope, client, { confirm: true });
        open(zoneId);
      }
      after = page.next ?? undefined;
    } while (after !== undefined);
    return { latest, listed, complete };
  };
  /** The copy leaves the screen, with its photos. Edits that were not sent stay in the database, locked. */
  const lose = async (zoneId: string) => {
    zones.delete(zoneId);
    troubled.delete(zoneId);
    await revokeReplica(db, { ...account, zoneId }, async () => {
      joined.remove(zoneId);
      db.run('DELETE FROM tupa_app_files_v1 WHERE zone=?', zoneId);
    });
  };
  const failure = (error: unknown): SyncState => {
    if (error instanceof Error && error.message === 'asset_corrupt') return 'blocked';
    if (!(error instanceof CloudError)) return 'offline';
    if (error.status === 401) return 'signed-out';
    return error.status >= 500 || error.status === 429 ? 'offline' : 'blocked';
  };
  const pass = async () => {
    let state: SyncState = 'synced';
    let reason: Snapshot['blockedBy'];
    try {
      const { latest, listed, complete } = await discover();
      const waiting: [string, OfflineReplica, ReturnType<typeof syncPlan>][] = [];
      // Hide every confirmed loss before any network work can stall or fail.
      for (const [id, replica] of zones) {
        const { cursor, pending } = replica.status();
        const plan = syncPlan({
          shared: joined.has(id),
          listed: listed.has(id),
          complete,
          viewer: joined.zones[id]?.role === 'view',
          pending: pending > 0,
          retry: troubled.has(id),
          cursor,
          latest: latest[id],
        });
        if (plan === 'revoke') await lose(id);
        else if (plan !== 'idle') waiting.push([id, replica, plan]);
      }
      const work = async () => {
        // One refused trip must not stop the others. No connection or no session stops them all.
        while (!closed && (state === 'synced' || state === 'blocked')) {
          const next = waiting.shift();
          if (!next) return;
          const [zoneId, replica, plan] = next;
          try {
            troubled.add(zoneId);
            if (plan === 'behind') {
              if (state === 'synced') state = 'blocked';
              reason = 'behind';
              continue;
            }
            if (plan === 'reconcile') await replica.sync();
            else {
              // A read-only pass must not pick up writes made while the pull is in flight.
              let page = await replica.catchUp();
              while (page.more && !closed) page = await replica.catchUp();
              if (plan !== 'pull') {
                if (state === 'synced') state = 'blocked';
                if (plan === 'viewOnly') reason ??= 'viewOnly';
              }
            }
            troubled.delete(zoneId);
          } catch (error) {
            if (error instanceof Error && error.message === 'asset_corrupt')
              reason ??= 'attachment';
            const isGone = error instanceof CloudError && error.message === 'zone_not_found';
            if (joined.has(zoneId) && isGone) await lose(zoneId);
            else if (state === 'synced' || state === 'blocked') state = failure(error);
          }
        }
      };
      await Promise.all(Array.from({ length: together }, work));
      if (closed) return;
    } catch (error) {
      state = failure(error);
    }
    if (
      state === 'synced' &&
      [...zones.values()].every((replica) => replica.status().pending === 0)
    ) {
      lastSync = Date.now();
      try {
        db.run(historySQL.save, profile, lastSync);
      } catch {
        // The records already committed. Keep the session time if the disk is full.
      }
    }
    publish(state, state === 'blocked' ? reason : undefined);
  };
  const sync = (): Promise<void> => {
    if (closed) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    clearTimeout(timer);
    running = (async () => {
      do {
        again = false;
        await pass();
      } while (again && !closed);
    })().finally(() => {
      running = undefined;
      if (!interval || closed) return;
      // Browsers do not always say that the connection is back, and something waits to be sent.
      const waits = snapshot.sync === 'offline' && snapshot.pending > 0;
      const look = () => {
        if (isWatched() || snapshot.pending > 0) void sync();
        else wait();
      };
      const wait = () => {
        timer = setTimeout(look, waits ? Math.min(interval, soon) : interval);
      };
      wait();
    });
    return running;
  };

  for (const { zoneId } of OfflineReplica.localZones(db, account)) open(zoneId);
  publish('syncing');
  if (interval) void sync();

  /** Show a saved edit at once and upload it in the background. */
  const saved = () => {
    publish(snapshot.sync === 'synced' ? 'syncing' : snapshot.sync);
    if (interval) void sync();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    async createZone(label, header, more = []) {
      const { scope, replica, record } = OfflineReplica.newZone(
        db,
        account,
        client,
        label,
        header,
        types,
      );
      zones.set(scope.zoneId, replica);
      const { file } = header;
      if (file)
        await withFile(scope.zoneId, file, (bytes) =>
          replica.updateWithAsset(record.id, {}, bytes),
        );
      for (const one of more) await add(replica, scope.zoneId, one);
      saved();
      return { zoneId: scope.zoneId, id: record.id };
    },
    async write(zoneId, writes) {
      const replica = zones.get(zoneId);
      if (!replica) throw Error('zone_not_found');
      // The server would refuse it, and it would stay on the device for good.
      if (joined.zones[zoneId]?.role === 'view') throw Error('view_only');
      const created: string[] = [];
      try {
        for (const write of writes) {
          if (write.kind === 'create') created.push((await add(replica, zoneId, write)).id);
          else if (write.kind === 'update') {
            const { id, patch, unset, file } = write;
            if (file)
              await withFile(zoneId, file, (bytes) =>
                replica.updateWithAsset(id, patch, bytes, unset),
              );
            else replica.update(id, patch, unset);
          } else if (write.kind === 'remove') replica.delete(write.id);
          else replica.restore(write.id);
        }
      } finally {
        saved();
      }
      return created;
    },
    async file(zoneId, assetId) {
      const active = zones.get(zoneId);
      if (closed || !active) return undefined;
      const [kept] = db.all(
        'SELECT body FROM tupa_app_files_v1 WHERE zone=? AND hash=?',
        zoneId,
        assetId,
      );
      if (kept) return new Blob([new Uint8Array(kept.body as Uint8Array)]);
      try {
        const bytes = await client.zoneReader(zoneId).download(assetId);
        if (closed || zones.get(zoneId) !== active) return undefined;
        keep(zoneId, assetId, bytes);
        return new Blob([bytes]);
      } catch {
        return undefined;
      }
    },
    sync,
    async close() {
      closed = true;
      clearTimeout(timer);
      listeners.clear();
      await running;
    },
  };
}
