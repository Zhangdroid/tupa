import { uuid, type CloudRecord } from '@tupa/schemas';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { joinedZones, type JoinedZones } from '@tupa/schemas/members';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { assetHash } from '@tupa/sdk/assets';
import { core } from '@tupa/sdk/core';
import { isProviderFailure, OfflineReplica, type OfflineSQLite } from '@tupa/sdk/offline';
import { replicaAccess, restoreReplicaAccess, revokeReplica } from '@tupa/sdk/revocation';
import { historySQL } from './generated/history';
import { syncPlan } from './generated/sync';
import {
  checkWrites,
  emptySnapshot,
  type NewRecord,
  type PersonalRecords,
  type RecordStore,
  recordsForZone,
  seenBy,
  type Snapshot,
  type SyncState,
} from './types';

function directoryPage(
  page: Awaited<ReturnType<TupaClient['ownedRecords']>>,
  after: string | undefined,
  limit: number,
  complete = true,
) {
  const { next, items } = page;
  const last = items.at(-1);
  const matches =
    last &&
    next === last.zoneId + '.' + last.id &&
    uuid.safeParse(last.zoneId).success &&
    uuid.safeParse(last.id).success;
  const decision = core().tupa_directory(
    items.length,
    limit,
    Number(next != null),
    Number(typeof next === 'string' && next > (after ?? '')),
    Number(!!matches),
    Number(complete),
    Number(page.zones != null),
  );
  if (decision < 0) throw Error('invalid_directory');
  return decision === 1;
}

export interface ReplicaOptions {
  db: OfflineSQLite;
  client: TupaClient;
  account: { origin: string; accountId: string };
  /** The record type of a zone header, such as `tupa.trip`. It finds the zones of this app. */
  directory: string;
  /** What the app declared. An edit that the server would refuse is refused here at once. */
  types?: AppDeclarationInput['types'] | undefined;
  /** The records lie in the zone `home` of this person. `directory` then only names the app. */
  personal?: PersonalRecords & { home: string };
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
    add(this: void, found: JoinedZones) {
      const next = { ...zones, ...found };
      if (JSON.stringify(next) !== JSON.stringify(zones)) save(next);
    },
    remove(zoneId: string) {
      const { [zoneId]: _, ...rest } = zones;
      save(rest);
    },
  };
}

/** What an app of single things keeps on the device beside its records, in bytes. */
const roomFor = { files: 300_000_000, thumbnails: 100_000_000 };

/** How long the headers of another app count as fresh. */
const fresh = 5 * 60_000;

/** The headers of the zones of another app, kept on the device to read without a connection. */
function besideStore(
  db: OfflineSQLite,
  client: TupaClient,
  { origin, accountId }: ReplicaOptions['account'],
  type: string,
  addJoined: (found: JoinedZones) => void,
  remove: (zoneId: string) => void,
) {
  db.exec(`CREATE TABLE IF NOT EXISTS tupa_beside_v1(
    account TEXT NOT NULL, type TEXT NOT NULL, records TEXT NOT NULL, PRIMARY KEY (account, type)
  )`);
  const account = JSON.stringify([origin, accountId]);
  const [row] = db.all(
    'SELECT records FROM tupa_beside_v1 WHERE account=? AND type=?',
    account,
    type,
  );
  let kept: string | undefined = row ? String(row.records) : '[]';
  let records = JSON.parse(kept) as CloudRecord[];
  // A header can disappear and return with the same ID while an attachment is in flight.
  const access = new Map(records.map(({ zoneId }) => [zoneId, Symbol()]));
  const forgotten = new Set<string>();
  let version = 0;
  let asked = 0;
  return {
    get records() {
      return records;
    },
    access: (zoneId: string) => access.get(zoneId),
    /** Counts the changes. */
    get version() {
      return version;
    },
    async refresh() {
      if (Date.now() - asked < fresh) return;
      const found: CloudRecord[] = [];
      const roles: JoinedZones = {};
      let after: string | undefined;
      do {
        const page = await client.ownedRecords(type, {
          limit: 100,
          shared: true,
          ...(after === undefined ? {} : { after }),
        });
        directoryPage(page, after, 100);
        Object.assign(roles, page.zones);
        found.push(...page.items);
        after = page.next ?? undefined;
      } while (after !== undefined);
      const next = JSON.stringify(found);
      if (next !== kept) {
        const visible = new Set(found.map(({ zoneId }) => zoneId));
        for (const id of access.keys()) {
          if (visible.has(id)) continue;
          access.delete(id);
          forgotten.add(id);
        }
        // Revoke in memory before touching a possibly full disk. A failed write
        // must clear the old cache before the same ID can acquire access again.
        kept = undefined;
        records = found;
        version++;
        for (const id of forgotten) {
          remove(id);
          forgotten.delete(id);
        }
        db.run('INSERT OR REPLACE INTO tupa_beside_v1 VALUES(?,?,?)', account, type, next);
        kept = next;
        for (const id of visible) if (!access.has(id)) access.set(id, Symbol());
      }
      addJoined(roles);
      asked = Date.now();
    },
  };
}

/** How many zones it fetches at a time, so that a new device does not wait for one after the other. */
const together = 4;

/** Reads and writes the device's own copy, and syncs with the server whenever it can. */
export function replicaStore({
  db,
  client,
  account,
  directory,
  types,
  personal,
  interval = 30_000,
  isWatched = () => true,
}: ReplicaOptions): RecordStore {
  const zones = new Map<string, OfflineReplica>();
  const listeners = new Set<() => void>();
  const joined = joinedStore(db, account);
  const isSeen = personal && seenBy(personal, personal.home);
  const clearFiles = (zoneId: string) => {
    db.run('DELETE FROM tupa_app_files_v1 WHERE zone=?', zoneId);
    db.run('DELETE FROM tupa_app_thumbnails_v1 WHERE zone=?', zoneId);
  };
  // Zones that are kept as a whole bring their headers with them.
  const beside =
    personal?.beside && !personal.inside
      ? besideStore(db, client, account, personal.beside, joined.add, (id) => {
          if (zones.has(id)) return;
          clearFiles(id);
          if (joined.has(id)) joined.remove(id);
        })
      : undefined;
  let snapshot: Snapshot = emptySnapshot;
  let running: Promise<void> | undefined;
  let again = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retrySeconds = 0;

  const open = (zoneId: string) => {
    let replica = zones.get(zoneId);
    if (!replica) {
      const projection = personal && recordsForZone(personal, zoneId === personal.home);
      replica = new OfflineReplica(db, { ...account, zoneId }, client, types, projection);
      zones.set(zoneId, replica);
    }
    return replica;
  };
  const readAll = () => {
    const records: CloudRecord[] = [];
    if (beside) records.push(...beside.records);
    for (const replica of zones.values()) {
      let after = '';
      for (;;) {
        const page = replica.list({ after, limit: 200 });
        records.push(...(isSeen ? page.filter(isSeen) : page));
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
  db.exec(
    'CREATE TABLE IF NOT EXISTS tupa_app_thumbnails_v1 (zone TEXT NOT NULL, hash TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY (zone, hash))',
  );
  /** Years of photos would fill the device, so there the ones that came first make room. */
  const makeRoom = (table: string, room: number) => {
    const [sum] = db.all(`SELECT sum(length(body)) AS size FROM ${table}`);
    let over = Number(sum?.size ?? 0) - room;
    while (over > 0) {
      const old = db.all(
        `SELECT rowid AS id, length(body) AS size FROM ${table} ORDER BY rowid LIMIT 20`,
      );
      // The newest one stays, however large it is.
      if (old.length < 2) return;
      for (const { id, size } of old.slice(0, 19)) {
        if (over <= 0) return;
        db.run(`DELETE FROM ${table} WHERE rowid=?`, Number(id));
        over -= Number(size);
      }
    }
  };
  const keepSmall = (zoneId: string, hash: string, bytes: ArrayBuffer) => {
    db.run(
      'INSERT OR IGNORE INTO tupa_app_thumbnails_v1(zone,hash,body) VALUES(?,?,?)',
      zoneId,
      hash,
      new Uint8Array(bytes),
    );
    makeRoom('tupa_app_thumbnails_v1', roomFor.thumbnails);
  };
  const keep = (zoneId: string, hash: string, bytes: ArrayBuffer) => {
    db.run(
      'INSERT OR REPLACE INTO tupa_app_files_v1(zone,hash,body) VALUES(?,?,?)',
      zoneId,
      hash,
      new Uint8Array(bytes),
    );
    if (personal) makeRoom('tupa_app_files_v1', roomFor.files);
  };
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
    const next = JSON.stringify([states, joined.zones, beside?.version]);
    // An idle poll changes nothing, so keep the same array and skip a render of every screen.
    const records = snapshot.ready && next === mark ? snapshot.records : readAll();
    mark = next;
    const pending = states.reduce((sum, state) => sum + state.pending, 0);
    if (
      snapshot.ready &&
      snapshot.arriving === undefined &&
      records === snapshot.records &&
      sync === snapshot.sync &&
      blockedBy === snapshot.blockedBy &&
      pending === snapshot.pending
    )
      return;
    snapshot = {
      records,
      zones: joined.zones,
      ...(personal && { home: personal.home }),
      pending,
      sync,
      ready: true,
      lastSync,
      blockedBy,
    };
    for (const listener of listeners) listener();
  };

  /** Zones whose last sync did not get through. */
  const troubled = new Set<string>();
  /** Finds the zones of this app, and says where the server has got to in each. */
  const discover = async () => {
    if (personal && !personal.inside) {
      const [page] = await Promise.all([
        client.ownedRecords(directory, { limit: 1, shared: true }),
        beside?.refresh(),
      ]);
      return {
        latest: page.latest ?? {},
        checkpoints: page.checkpoints ?? {},
        listed: new Set<string>(),
        complete: false,
      };
    }
    let after: string | undefined;
    let latest: Record<string, number> = {};
    let checkpoints: Record<string, string> = {};
    const found = new Set<string>();
    const roles: JoinedZones = {};
    let complete = true;
    do {
      const page = await client.ownedRecords(personal?.beside ?? directory, {
        limit: 30,
        shared: true,
        ...(after === undefined ? {} : { after }),
      });
      complete = directoryPage(page, after, 30, complete);
      Object.assign(roles, page.zones);
      latest = { ...latest, ...page.latest };
      if (page.checkpoints) checkpoints = { ...checkpoints, ...page.checkpoints };
      for (const { zoneId } of page.items) found.add(zoneId);
      after = page.next ?? undefined;
    } while (after !== undefined);
    // Do not publish a partial role change or reopen a held queue from a broken scan.
    const listed = new Set(Object.keys(roles));
    joined.add(roles);
    for (const zoneId of found) {
      const scope = { ...account, zoneId };
      const access = replicaAccess(db, scope);
      if (!core().tupa_admit(Number(access !== 'active'), Number(listed.has(zoneId)))) continue;
      if (access === 'cleanup')
        await revokeReplica(db, scope, async () => {
          clearFiles(zoneId);
        });
      if (replicaAccess(db, scope) === 'locked')
        await restoreReplicaAccess(db, scope, client, { confirm: true });
      open(zoneId);
    }
    return { latest, checkpoints, listed, complete };
  };
  /** On a new device thousands of records take a while. The person sees how far they are. */
  const arrive = async (replica: OfflineReplica, goal = 0) => {
    const { cursor } = replica.status();
    if (cursor || goal < 500) return;
    for (let more = true; more && !closed;) {
      const state = await replica.catchUp(4);
      more = state.more;
      snapshot = { ...snapshot, arriving: Math.min(1, state.cursor / goal) };
      for (const listener of listeners) listener();
    }
  };
  /** The copy leaves the screen, with its photos. Edits that were not sent stay in the database, locked. */
  const lose = async (zoneId: string) => {
    zones.delete(zoneId);
    troubled.delete(zoneId);
    await revokeReplica(db, { ...account, zoneId }, async () => {
      joined.remove(zoneId);
      clearFiles(zoneId);
    });
  };
  const failure = (error: unknown): SyncState => {
    const status =
      error instanceof CloudError
        ? error.status
        : isProviderFailure(error)
          ? -2
          : error instanceof Error && ['asset_corrupt', 'not_writable'].includes(error.message)
            ? -1
            : 0;
    switch (core().tupa_failure(status)) {
      case 1:
        return 'signed-out';
      case 2:
        retrySeconds = core().tupa_retry_delay(status, snapshot.pending, retrySeconds);
        return 'offline';
      default:
        return 'blocked';
    }
  };
  /** Whether the person may still open a zone, as one of this app or as one beside it. */
  const opened = (zoneId: string) => {
    const replica = zones.get(zoneId);
    if (replica) return () => !closed && zones.get(zoneId) === replica;
    const access = beside?.access(zoneId);
    return () => !closed && access !== undefined && beside?.access(zoneId) === access;
  };
  const pass = async () => {
    let state: SyncState = 'synced';
    let reason: Snapshot['blockedBy'];
    try {
      const { latest, checkpoints, listed, complete } = await discover();
      const waiting: [string, OfflineReplica, ReturnType<typeof syncPlan>][] = [];
      // Hide every confirmed loss before any network work can stall or fail.
      for (const [id, replica] of zones) {
        const { cursor, pending } = replica.status();
        const backfill = replica.needsBackfill();
        if (backfill) mark = '';
        const plan = syncPlan({
          shared: joined.has(id),
          listed: listed.has(id),
          complete,
          viewer: joined.zones[id]?.role === 'view',
          pending: pending > 0,
          retry: backfill || troubled.has(id),
          cursor,
          latest: latest[id],
          checkpoint: replica.checkpoint(cursor),
          remoteMark: checkpoints[id],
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
            await arrive(replica, latest[zoneId]);
            if (plan === 'reconcile') {
              await replica.sync();
              if (replica.paused().length && state === 'synced') state = 'blocked';
            } else {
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
            if (error instanceof Error && error.message === 'history_changed') reason = 'behind';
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
    const success = Number(
      core().tupa_success(
        Number(state === 'synced'),
        Number([...zones.values()].some((replica) => replica.status().pending !== 0)),
        BigInt(Date.now()),
      ),
    );
    if (success > 0) {
      lastSync = success;
      try {
        db.run(historySQL.save, profile, lastSync);
      } catch {
        // The records already committed. Keep the session time if the disk is full.
      }
    }
    if (state !== 'offline') retrySeconds = 0;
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
      // The shared clock covers temporary failures. Explicit sync still runs immediately.
      const delay = retrySeconds ? retrySeconds * 1000 : interval;
      const look = () => {
        if (isWatched() || snapshot.pending > 0) void sync();
        else wait();
      };
      const wait = () => {
        timer = setTimeout(look, delay);
      };
      wait();
    });
    return running;
  };

  const repairable = (zoneId: string) => {
    const replica = zones.get(zoneId);
    if (closed || !replica || joined.zones[zoneId]?.role === 'view') throw Error('zone_not_found');
    return replica;
  };

  if (personal) open(personal.home);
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
    async pendingRecords(zoneId, after) {
      return repairable(zoneId).pendingReviews(after);
    },
    async recover(zoneId, { id, operations, action }) {
      const result = repairable(zoneId).recoverPending(id, operations, action);
      if (action !== 'export') await sync();
      return result;
    },
    async createZone(label, header, more = []) {
      if (personal) throw Error('not_writable');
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
      if (personal)
        checkWrites(personal, writes, (id) => replica.get(id)?.type, zoneId === personal.home);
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
    async assetLink(zoneId, assetId) {
      const isOpen = opened(zoneId);
      if (!isOpen()) return undefined;
      const url = await client.assetLink(zoneId, assetId);
      return isOpen() ? url : undefined;
    },
    async file(zoneId, assetId, cacheOnly) {
      const isOpen = opened(zoneId);
      if (!isOpen()) return undefined;
      const [kept] = db.all(
        'SELECT body FROM tupa_app_files_v1 WHERE zone=? AND hash=?',
        zoneId,
        assetId,
      );
      if (kept) {
        const cached = new Uint8Array(kept.body as Uint8Array);
        const intact = (await assetHash(cached.buffer)) === assetId;
        if (!isOpen()) return undefined;
        if (intact) return new Blob([cached]);
      }
      // The outbox is durable even when the disposable cache was evicted.
      // Never replace an upload source with bytes from the network here.
      let bytes = zones.get(zoneId)?.pendingAsset(assetId);
      if (!bytes && cacheOnly) return undefined;
      if (!bytes) {
        try {
          bytes = await client.zoneReader(zoneId).download(assetId);
        } catch {
          return undefined;
        }
      }
      if ((await assetHash(bytes)) !== assetId || !isOpen()) return undefined;
      try {
        keep(zoneId, assetId, bytes);
      } catch {
        // Low disk space need not stop a verified read.
      }
      return new Blob([bytes]);
    },
    async thumbnail(zoneId, assetId) {
      const isOpen = opened(zoneId);
      if (!isOpen()) return undefined;
      const [kept] = db.all(
        'SELECT body FROM tupa_app_thumbnails_v1 WHERE zone=? AND hash=?',
        zoneId,
        assetId,
      );
      if (kept) return new Blob([new Uint8Array(kept.body as Uint8Array)]);
      try {
        const small = await client.zoneThumbnail(zoneId, assetId);
        const bytes = await small.arrayBuffer();
        if (!isOpen()) return undefined;
        keepSmall(zoneId, assetId, bytes);
        return small;
      } catch {
        return undefined;
      }
    },
    async keepThumbnail(zoneId, assetId, file) {
      const isOpen = opened(zoneId);
      if (!isOpen()) return;
      const bytes = await file.arrayBuffer();
      if (!isOpen()) return;
      keepSmall(zoneId, assetId, bytes);
      if (joined.zones[zoneId]?.role === 'view' || (personal && zoneId !== personal.home)) return;
      // Only other devices gain from it, so a failure here costs nothing now.
      await client.putThumbnail(zoneId, assetId, file).catch(() => {});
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
