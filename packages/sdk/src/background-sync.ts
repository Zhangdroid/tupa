import { activeGeneration, lockSchema, scopeKey } from './access-lock';
import { uuid } from '@tupa/schemas';
import type { LoginSessions } from '@tupa/schemas/sessions';
import type { TupaClient } from './index';
import { uuid7 } from './uuid';
import {
  OfflineReplica,
  type LargeAssetProvider,
  type OfflineSQLite,
  type ReplicaScope,
} from './offline';

export interface LoginReview {
  readonly deviceId: string;
  readonly items: readonly Readonly<LoginSessions['items'][number] & { observedHere: boolean }>[];
}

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
  /** Divide remaining time among the eligible zones in this round. */
  fairShare?: boolean;
  /** Opt into persistent per-zone delays after a failed or timed-out attempt. */
  backoff?: { initialMs: number; maxMs: number };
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
CREATE TABLE IF NOT EXISTS tupa_device_v1 (
  profile TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS tupa_observed_sessions_v1 (
  profile TEXT NOT NULL, session TEXT NOT NULL, PRIMARY KEY(profile,session)
);
CREATE TABLE IF NOT EXISTS tupa_background_zones_v1 (
  id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT NOT NULL, zone TEXT NOT NULL,
  UNIQUE(profile,zone)
);
CREATE INDEX IF NOT EXISTS tupa_background_order_v1 ON tupa_background_zones_v1(profile,id);
CREATE TABLE IF NOT EXISTS tupa_background_retry_v1 (
 registration INTEGER PRIMARY KEY, attempts INTEGER NOT NULL, failed INTEGER NOT NULL, retry INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS tupa_background_release_v1 AFTER DELETE ON tupa_background_zones_v1
BEGIN
  DELETE FROM tupa_background_retry_v1 WHERE registration=OLD.id;
END;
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

  private readonly reviews = new WeakSet<LoginReview>();

  private deviceId() {
    this.db.run(
      'INSERT OR IGNORE INTO tupa_device_v1(profile,id) VALUES(?,?)',
      this.profile,
      uuid7(),
    );
    return uuid.parse(
      this.db.all('SELECT id FROM tupa_device_v1 WHERE profile=?', this.profile)[0]?.id,
    );
  }

  /** Only inspect explicitly selected handles. Never upload local diagnostics. */
  deviceStatus(selected: readonly { zoneId: string; replica: OfflineReplica }[]) {
    const registered = new Set(this.list().map((s) => s.zoneId));
    const retry = new Map(this.retries().map((row) => [row.zoneId, row]));
    const seen = new Set<string>();
    const zones = selected.map(({ zoneId, replica }) => {
      const scope = { ...this.account, zoneId: uuid.parse(zoneId) };
      if (seen.has(zoneId)) throw Error('duplicate_zone');
      seen.add(zoneId);
      const status = replica.diagnostics({ scope, storage: this.db });
      return {
        zoneId,
        registered: registered.has(zoneId),
        retry: retry.get(zoneId) ?? null,
        ...status,
      };
    });
    return { deviceId: this.deviceId(), zones };
  }

  /** Session IDs are login identities. A repeated label is never a device association. */
  async reviewLogins(client: TupaClient): Promise<LoginReview> {
    if (this.account.grantId !== undefined || client.homeOrigin !== this.account.origin)
      throw Error('scope_mismatch');
    const credentials = client.credentials;
    const token = credentials.accessToken;
    const check = () => {
      if (client.credentials !== credentials || client.credentials.accessToken !== token)
        throw Error('session_changed');
    };
    if ((await client.account()).id !== this.account.accountId) throw Error('account_mismatch');
    check();
    const { items } = await client.loginSessions();
    check();
    const current = items.filter((item) => item.current);
    const active = new Set(items.map((item) => item.id));
    if (current.length !== 1 || active.size !== items.length) throw Error('invalid_inventory');
    const deviceId = this.deviceId();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.run(
        'INSERT OR IGNORE INTO tupa_observed_sessions_v1 VALUES(?,?)',
        this.profile,
        current[0]!.id,
      );
      const observed = new Set<string>();
      for (const row of this.db.all(
        'SELECT session FROM tupa_observed_sessions_v1 WHERE profile=?',
        this.profile,
      )) {
        const id = String(row.session);
        if (active.has(id)) observed.add(id);
        else
          this.db.run(
            'DELETE FROM tupa_observed_sessions_v1 WHERE profile=? AND session=?',
            this.profile,
            id,
          );
      }
      const review = Object.freeze({
        deviceId,
        items: Object.freeze(
          items.map((item) => Object.freeze({ ...item, observedHere: observed.has(item.id) })),
        ),
      });
      this.db.exec('COMMIT');
      this.reviews.add(review);
      return review;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Confirm one other reviewed session, rechecking the identity before sending DELETE. */
  async revokeOtherLogin(
    client: TupaClient,
    review: LoginReview,
    id: string,
    decision: { confirm: true },
  ) {
    const target = review?.items?.find((item) => item.id === id);
    if (decision?.confirm !== true || !this.reviews.has(review) || !target || target.current)
      throw Error('review_required');
    this.reviews.delete(review);
    const credentials = client.credentials;
    const token = credentials.accessToken;
    const fresh = await this.reviewLogins(client);
    if (
      client.credentials !== credentials ||
      client.credentials.accessToken !== token ||
      fresh.deviceId !== review.deviceId ||
      fresh.items.find((item) => item.current)?.id !==
        review.items.find((item) => item.current)?.id ||
      !fresh.items.some(
        (item) =>
          item.id === target.id &&
          !item.current &&
          item.createdAt === target.createdAt &&
          item.device === target.device,
      )
    )
      throw Error('review_changed');
    await client.revokeSession(target.id);
    this.db.run(
      'DELETE FROM tupa_observed_sessions_v1 WHERE profile=? AND session=?',
      this.profile,
      target.id,
    );
  }

  /** Inspect retry metadata locally. No failed request or provider details are stored. */
  retries() {
    return this.db
      .all(
        `SELECT z.zone,r.attempts,r.failed,r.retry FROM tupa_background_retry_v1 r
      JOIN tupa_background_zones_v1 z ON z.id=r.registration WHERE z.profile=? ORDER BY r.retry,z.id`,
        this.profile,
      )
      .map((row) => ({
        zoneId: String(row.zone),
        failures: Number(row.attempts),
        failedAt: Number(row.failed),
        retryAt: Number(row.retry),
      }));
  }

  /** Permit another attempt after the user fixes a problem. Does not start a task. */
  retryNow(scope: ReplicaScope) {
    this.db.run(
      `DELETE FROM tupa_background_retry_v1 WHERE registration IN
      (SELECT id FROM tupa_background_zones_v1 WHERE profile=? AND zone=?)`,
      this.profile,
      this.zone(scope),
    );
  }

  /** Run once. A process crash releases the account lease at the deadline. */
  async run(resolve: Resolve, options: BackgroundOptions = {}): Promise<BackgroundReport> {
    const backoff = options.backoff && {
      initialMs: positive(options.backoff.initialMs),
      maxMs: positive(options.backoff.maxMs),
    };
    if (backoff && backoff.initialMs > backoff.maxMs) throw Error('invalid_budget');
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
      const now = Date.now();
      const zones = this.db.all(
        `SELECT z.id,z.zone,r.attempts FROM tupa_background_zones_v1 z
        LEFT JOIN tupa_background_retry_v1 r ON r.registration=z.id
        WHERE z.profile=? AND (?=0 OR r.retry IS NULL OR r.retry<=? OR r.failed>?)
        ORDER BY z.id<=?,z.id LIMIT ?`,
        this.profile,
        Number(!!backoff),
        now,
        now,
        Number(lease.last),
        maxZones + 1,
      );
      const schedule = zones.slice(0, maxZones);
      for (const [index, { id, zone, attempts }] of schedule.entries()) {
        if (signal?.aborted || Date.now() >= deadline) break;
        this.db.run(
          'UPDATE tupa_background_runs_v1 SET last=? WHERE profile=? AND owner=?',
          Number(id),
          this.profile,
          owner,
        );
        const scope = { ...this.account, zoneId: String(zone) };
        const start = Date.now();
        const share = options.fairShare
          ? Math.max(1, Math.floor((deadline - start) / (schedule.length - index)))
          : zoneTimeout;
        const end = Math.min(deadline, start + Math.min(zoneTimeout, share));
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
        // A stale lease or removed/re-added registration cannot change new retry state.
        const state = results.at(-1)!.state;
        if (state === 'synced' || state === 'limited') {
          this.db.run(
            `DELETE FROM tupa_background_retry_v1 WHERE registration=? AND EXISTS(
            SELECT 1 FROM tupa_background_runs_v1 WHERE profile=? AND owner=?)`,
            Number(id),
            this.profile,
            owner,
          );
        } else if (backoff && (state === 'failed' || state === 'timed_out') && !signal?.aborted) {
          const failed = Date.now();
          const failures = Number(attempts ?? 0) + 1;
          const delay = Math.min(
            backoff.maxMs,
            backoff.initialMs * 2 ** Math.min(failures - 1, 31),
          );
          this.db.run(
            `INSERT OR REPLACE INTO tupa_background_retry_v1(registration,attempts,failed,retry)
            SELECT z.id,?,?,? FROM tupa_background_zones_v1 z JOIN tupa_background_runs_v1 r ON z.profile=r.profile
            WHERE z.profile=? AND z.id=? AND r.owner=?`,
            failures,
            failed,
            failed + delay,
            this.profile,
            Number(id),
            owner,
          );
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
