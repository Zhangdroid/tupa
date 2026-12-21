import { activeGeneration, lockSchema, scopeKey } from './access-lock';
import { uuid } from '@tupa/schemas';
import {
  OfflineReplica,
  type LargeAssetProvider,
  type OfflineSQLite,
  type ReplicaScope,
} from './offline';

type Identity = Omit<ReplicaScope, 'zoneId'>;
type Resolve = (
  scope: ReplicaScope,
  signal: AbortSignal,
) => LargeAssetProvider | Promise<LargeAssetProvider>;

export interface BackgroundOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  zoneTimeoutMs?: number;
  maxZones?: number;
  /** Per zone, counts provider calls including individual uploads and feed pages. */
  maxRequests?: number;
}

type Interrupted = 'cancelled' | 'timed_out' | 'removed' | 'limited';
export interface BackgroundReport {
  state: 'busy' | 'finished' | 'cancelled' | 'timed_out' | 'limited';
  results: Array<
    { zoneId: string } & ({ state: 'synced'; pending: number } | { state: Interrupted | 'failed' })
  >;
}

// Registration is explicit. Never scan all local replicas or store credentials.
const schema = `
${lockSchema}
CREATE TABLE IF NOT EXISTS tupa_background_zones_v1 (
  id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT NOT NULL, zone TEXT NOT NULL,
  UNIQUE(profile,zone)
);
CREATE INDEX IF NOT EXISTS tupa_background_order_v1 ON tupa_background_zones_v1(profile,id);
CREATE TABLE IF NOT EXISTS tupa_background_runs_v1 (
  profile TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL, last INTEGER NOT NULL DEFAULT 0
);
`;

function identity({ origin, accountId, grantId }: Identity): Identity {
  const url = new URL(origin);
  if (
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    typeof accountId !== 'string' ||
    !accountId ||
    accountId.length > 256 ||
    (grantId !== undefined && (typeof grantId !== 'string' || !grantId))
  )
    throw Error('invalid_profile');
  return { origin: url.origin, accountId, ...(grantId === undefined ? {} : { grantId }) };
}

function positive(n: number) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) throw Error('invalid_budget');
  return n;
}

class Stop extends Error {
  constructor(readonly state: Interrupted) {
    super(state);
  }
}

// Ignore late network results, including results from transports that cannot abort.
// A timed-out push may have committed remotely. OfflineReplica will replay the same IDs.
function bounded(
  provider: LargeAssetProvider,
  scope: ReplicaScope,
  check: () => void,
  remaining: number,
): LargeAssetProvider {
  const bound: LargeAssetProvider = provider.syncProvider?.(scope) ?? provider;
  if (!bound.assertScope) throw Error('unbound_provider');
  bound.assertScope(scope);
  const request = async <T>(send: () => Promise<T>) => {
    check();
    if (remaining-- <= 0) throw new Stop('limited');
    const result = await send();
    check();
    return result;
  };
  return {
    pull: (cursor, limit) => request(() => bound.pull(cursor, limit)),
    push: (operations) => request(() => bound.push(operations)),
    ...(bound.ensureZone && {
      ensureZone: (name: string) => request(() => bound.ensureZone!(name)),
    }),
    ...(bound.uploadLarge && {
      uploadLarge: (file, active) =>
        request(() =>
          bound.uploadLarge!(file, () => {
            check();
            active();
          }),
        ),
    }),
    ...(bound.upload && {
      upload: (hash: string, data: ArrayBuffer) => request(() => bound.upload!(hash, data)),
    }),
  };
}

/** A single account or invitation's persistent opt-in list and bounded scheduler. */
export class BackgroundSync {
  private readonly account: Identity;
  private readonly profile: string;

  constructor(
    private readonly db: OfflineSQLite,
    account: Identity,
  ) {
    this.account = identity(account);
    this.profile = JSON.stringify(this.account);
    db.exec(schema);
  }

  private zone(scope: ReplicaScope) {
    if (JSON.stringify(identity(scope)) !== this.profile) throw Error('scope_mismatch');
    return uuid.parse(scope.zoneId);
  }

  register(scope: ReplicaScope) {
    const zone = this.zone(scope);
    activeGeneration(this.db, scopeKey(scope));
    this.db.run(
      'INSERT OR IGNORE INTO tupa_background_zones_v1(profile,zone) VALUES(?,?)',
      this.profile,
      zone,
    );
  }

  unregister(scope: ReplicaScope) {
    this.db.run(
      'DELETE FROM tupa_background_zones_v1 WHERE profile=? AND zone=?',
      this.profile,
      this.zone(scope),
    );
  }

  /** Leave the local view, pending operations and file bytes intact. */
  clear() {
    this.db.run('DELETE FROM tupa_background_zones_v1 WHERE profile=?', this.profile);
  }

  list(): ReplicaScope[] {
    return this.db
      .all('SELECT zone FROM tupa_background_zones_v1 WHERE profile=? ORDER BY id', this.profile)
      .map((row) => ({ ...this.account, zoneId: uuid.parse(row.zone) }));
  }

  /** Run once. A process crash releases the account lease at the deadline. */
  async run(resolve: Resolve, options: BackgroundOptions = {}): Promise<BackgroundReport> {
    const deadline = Date.now() + positive(options.timeoutMs ?? 20000);
    const zoneTimeout = positive(options.zoneTimeoutMs ?? 8000);
    const maxZones = positive(options.maxZones ?? 8);
    const maxRequests = positive(options.maxRequests ?? 32);
    const results: BackgroundReport['results'] = [];
    const { signal } = options;
    if (signal?.aborted) return { state: 'cancelled', results };
    const owner = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    this.db.run(
      `INSERT INTO tupa_background_runs_v1(profile,owner,expires) VALUES(?,?,?)
      ON CONFLICT(profile) DO UPDATE SET owner=excluded.owner,expires=excluded.expires
      WHERE expires<=?`,
      this.profile,
      owner,
      deadline,
      Date.now(),
    );
    const [lease] = this.db.all(
      'SELECT last FROM tupa_background_runs_v1 WHERE profile=? AND owner=?',
      this.profile,
      owner,
    );
    if (!lease) return { state: 'busy', results };
    try {
      // Advance before the attempt so a hung first zone cannot starve the rest.
      const zones = this.db.all(
        `SELECT id,zone FROM tupa_background_zones_v1
        WHERE profile=? ORDER BY id<=?,id LIMIT ?`,
        this.profile,
        Number(lease.last),
        maxZones + 1,
      );
      for (const { id, zone } of zones.slice(0, maxZones)) {
        if (signal?.aborted || Date.now() >= deadline) break;
        this.db.run(
          'UPDATE tupa_background_runs_v1 SET last=? WHERE profile=? AND owner=?',
          Number(id),
          this.profile,
          owner,
        );
        const scope = { ...this.account, zoneId: String(zone) };
        const end = Math.min(deadline, Date.now() + zoneTimeout);
        const controller = new AbortController();
        const abort = () => controller.abort();
        const timer = setTimeout(abort, Math.max(0, end - Date.now()));
        signal?.addEventListener('abort', abort);
        const check = () => {
          if (signal?.aborted) throw new Stop('cancelled');
          if (controller.signal.aborted || Date.now() >= end) throw new Stop('timed_out');
          if (
            !this.db.all(
              `SELECT 1 FROM tupa_background_runs_v1 r
              JOIN tupa_background_zones_v1 z ON z.profile=r.profile
              WHERE r.profile=? AND r.owner=? AND z.id=? AND z.zone=?`,
              this.profile,
              owner,
              Number(id),
              scope.zoneId,
            ).length
          )
            throw new Stop('removed');
        };
        const attempt = async () => {
          check();
          uuid.parse(scope.zoneId);
          const provider = await resolve({ ...scope }, controller.signal);
          check();
          const replica = new OfflineReplica(
            this.db,
            scope,
            bounded(provider, scope, check, maxRequests),
          );
          await replica.sync();
          check();
          return replica.status().pending;
        };
        try {
          const stopped = new Promise<never>((_, reject) => {
            controller.signal.addEventListener(
              'abort',
              () => reject(new Stop(signal?.aborted ? 'cancelled' : 'timed_out')),
              { once: true },
            );
          });
          const pending = await Promise.race([attempt(), stopped]);
          results.push({ zoneId: scope.zoneId, state: 'synced', pending });
        } catch (error) {
          results.push({
            zoneId: scope.zoneId,
            state: error instanceof Stop ? error.state : 'failed',
          });
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          abort();
        }
      }
      if (signal?.aborted) return { state: 'cancelled', results };
      if (Date.now() >= deadline) return { state: 'timed_out', results };
      return { state: zones.length > maxZones ? 'limited' : 'finished', results };
    } finally {
      this.db.run(
        "UPDATE tupa_background_runs_v1 SET owner='',expires=0 WHERE profile=? AND owner=?",
        this.profile,
        owner,
      );
    }
  }
}

/** Define at module scope. Registration requires a separate explicit opt-in. */
export function defineSyncTask<T>(
  name: string,
  tasks: {
    defineTask(name: string, handler: (event: { error?: unknown }) => Promise<T>): void;
    isTaskRegisteredAsync(name: string): Promise<boolean>;
  },
  scheduler: {
    registerTaskAsync(name: string): Promise<void>;
    unregisterTaskAsync(name: string): Promise<void>;
    BackgroundTaskResult: { Success: T; Failed: T };
  },
  run: () => Promise<BackgroundReport>,
) {
  const { Success, Failed } = scheduler.BackgroundTaskResult;
  tasks.defineTask(name, async ({ error }) => {
    if (error) return Failed;
    try {
      const report = await run();
      return report.state === 'timed_out' ||
        report.state === 'cancelled' ||
        report.results.some(
          (r) => r.state === 'failed' || r.state === 'timed_out' || r.state === 'cancelled',
        )
        ? Failed
        : Success;
    } catch {
      return Failed;
    }
  });
  let queue = Promise.resolve();
  return function setEnabled(enabled: boolean) {
    const next = queue.then(async () => {
      if ((await tasks.isTaskRegisteredAsync(name)) === enabled) return;
      if (enabled) await scheduler.registerTaskAsync(name);
      else await scheduler.unregisterTaskAsync(name);
    });
    queue = next.catch(() => {});
    return next;
  };
}
