import { projectionDeltaPage, type ProjectionDeltaInput } from '@tupa/schemas/projection-delta';
import type { OfflineSQLite } from './offline';
import { CloudError } from './index';

type Entry = { key: string; revision: string };
function byKey(a: Entry, b: Entry) {
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}
type Page<T extends Entry> = {
  version: 1;
  scope: string;
  purpose: string;
  snapshot: string;
  expiresAt: number;
  items: T[];
  next?: string | undefined;
};
type Grant = { id: string; scope: string; purpose: string; expiresAt: number };
type Cursor = { after: string; snapshot: string };

// One row is the last complete authorized snapshot. No bearer, original
// record, participant ID or private annotations belong in this cache.
export class ProjectionCache<T extends Entry> {
  private running: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private stale = true;
  private readonly grant: Grant;
  constructor(
    private db: OfflineSQLite,
    grant: Grant,
    private fetchPage: (cursor?: Cursor) => Promise<unknown>,
    private schema: { parse(input: unknown): Page<T> },
    private fetchDelta?: (input: ProjectionDeltaInput) => Promise<unknown>,
  ) {
    const { id, scope, purpose, expiresAt } = grant;
    this.grant = { id, scope, purpose, expiresAt };
    db.exec(`CREATE TABLE IF NOT EXISTS tupa_projection_v1 (
      scope TEXT PRIMARY KEY, grant_id TEXT NOT NULL, expires INTEGER NOT NULL, snapshot TEXT, items TEXT NOT NULL
    )`);
    db.run(
      `INSERT INTO tupa_projection_v1(scope,grant_id,expires,items) VALUES(?,?,?,'[]')
      ON CONFLICT(scope) DO UPDATE SET grant_id=excluded.grant_id, expires=excluded.expires, snapshot=NULL, items='[]'
      WHERE grant_id<>excluded.grant_id`,
      scope,
      id,
      expiresAt,
    );
    this.checkExpiry();
  }

  /** Read current local views together. Never persist a second combined snapshot. */
  static combine<T extends Entry>(caches: readonly ProjectionCache<T>[]) {
    const seen = new Set<string>();
    const keys = new Set<string>();
    const sources = caches.map((cache) => {
      const { scope, purpose } = cache.grant;
      if (purpose !== caches[0]!.grant.purpose) throw Error('mixed_projection_purposes');
      if (seen.has(scope)) throw Error('duplicate_projection_scope');
      seen.add(scope);
      const snapshot = cache.read();
      if (!snapshot) return { scope, state: 'unavailable' as const, items: [] as T[] };
      for (const item of snapshot.items) {
        if (keys.has(item.key)) throw Error('duplicate_projection_entry');
        keys.add(item.key);
      }
      return {
        scope,
        state: snapshot.stale ? ('stale' as const) : ('ready' as const),
        items: snapshot.items,
        expiresAt: snapshot.expiresAt,
      };
    });
    // Expiry can occur during parsing of a different large cache.
    const now = Date.now();
    for (const source of sources) {
      if (source.expiresAt !== undefined && source.expiresAt <= now)
        throw Error('projection_expired');
    }
    return {
      sources,
      items: sources.flatMap((source) => source.items),
      complete: sources.length > 0 && sources.every((source) => source.state === 'ready'),
    };
  }

  private row() {
    return this.db.all(
      'SELECT expires,snapshot,items FROM tupa_projection_v1 WHERE scope=? AND grant_id=?',
      this.grant.scope,
      this.grant.id,
    )[0];
  }
  private checkExpiry() {
    const row = this.row();
    if (row && Math.min(Number(row.expires), this.grant.expiresAt) <= Date.now()) {
      this.clear();
      return;
    }
    return row;
  }
  read() {
    const row = this.checkExpiry();
    if (!row?.snapshot) return;
    return {
      items: JSON.parse(String(row.items)) as T[],
      stale: this.stale,
      expiresAt: Number(row.expires),
    };
  }
  /** Only combine private data with the exact current, freshly authorized grant. */
  verified(grant: Grant) {
    if (
      grant.id !== this.grant.id ||
      grant.scope !== this.grant.scope ||
      grant.purpose !== this.grant.purpose ||
      grant.expiresAt <= Date.now()
    )
      return;
    const snapshot = this.read();
    if (snapshot && !snapshot.stale) return snapshot;
  }
  clear() {
    void this.stop();
    this.db.run(
      'DELETE FROM tupa_projection_v1 WHERE scope=? AND grant_id=?',
      this.grant.scope,
      this.grant.id,
    );
  }
  refresh() {
    this.running ??= this.collect().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }
  private async collect(retrySnapshot = true): Promise<void> {
    this.stale = true;
    const previous = this.checkExpiry();
    if (!previous) throw Error('projection_unavailable');
    const since =
      this.fetchDelta && typeof previous.snapshot === 'string' ? previous.snapshot : undefined;
    const baseline: T[] = since ? JSON.parse(String(previous.items)) : [];
    baseline.sort(byKey);
    const items = new Map(baseline.map((item) => [item.key, item]));
    let offset = 0;
    const seen = new Set<string>();
    let cursor: Cursor | undefined;
    const { scope, id, purpose } = this.grant;
    let expires = this.grant.expiresAt;
    try {
      for (;;) {
        let page: Page<T>;
        let removed: string[] = [];
        let known: Entry[] = [];
        let more = false;
        if (this.fetchDelta) {
          // An unchanged poll needs only the visible snapshot and one opaque pair.
          const size = since && !cursor ? 1 : 100;
          known = baseline
            .slice(offset, offset + size)
            .map(({ key, revision }) => ({ key, revision }));
          more = offset + known.length < baseline.length;
          const response = projectionDeltaPage.parse(
            await this.fetchDelta({
              scope,
              known,
              more,
              ...(cursor ?? (since ? { since } : {})),
            }),
          );
          const { removed: withdrawn, ...body } = response;
          removed = withdrawn;
          page = this.schema.parse(body);
        } else page = this.schema.parse(await this.fetchPage(cursor));
        if (
          page.scope !== scope ||
          page.purpose !== purpose ||
          page.version !== 1 ||
          (cursor && page.snapshot !== cursor.snapshot)
        )
          throw Error('projection_mismatch');
        expires = Math.min(expires, page.expiresAt);
        if (!this.checkExpiry() || expires <= Date.now()) {
          this.clear();
          throw Error('projection_unavailable');
        }
        if (this.fetchDelta) {
          const keys = new Set(known.map((item) => item.key));
          const after = cursor?.after ?? '';
          const unchanged = !cursor && since === page.snapshot;
          if (
            (unchanged && (page.next || page.items.length || removed.length)) ||
            (!unchanged && more && (!page.next || page.next > known.at(-1)!.key)) ||
            (page.next &&
              (page.next <= after ||
                (!keys.has(page.next) && !page.items.some((item) => item.key === page.next)))) ||
            removed.some((key) => !keys.has(key))
          )
            throw Error('invalid_cursor');
          if (unchanged) {
            if (expires < Number(previous.expires))
              this.db.run(
                'UPDATE tupa_projection_v1 SET expires=min(expires,?) WHERE scope=? AND grant_id=?',
                expires,
                scope,
                id,
              );
            this.stale = false;
            return;
          }
          for (const key of [...removed, ...page.items.map((item) => item.key)]) {
            if (key <= after || (page.next && key > page.next) || seen.has(key))
              throw Error('invalid_delta');
            seen.add(key);
          }
          for (const key of removed) items.delete(key);
          while (page.next && offset < baseline.length && baseline[offset]!.key <= page.next)
            offset++;
        }
        for (const item of page.items) {
          if (!this.fetchDelta && items.has(item.key)) throw Error('duplicate_projection');
          items.set(item.key, item);
        }
        if (!page.next) {
          this.db.run(
            'UPDATE tupa_projection_v1 SET expires=?,snapshot=?,items=? WHERE scope=? AND grant_id=?',
            expires,
            page.snapshot,
            JSON.stringify(this.fetchDelta ? [...items.values()].sort(byKey) : [...items.values()]),
            scope,
            id,
          );
          this.stale = false;
          return;
        }
        if (!this.fetchDelta && page.next !== page.items.at(-1)?.key) throw Error('invalid_cursor');
        cursor = { after: page.next, snapshot: page.snapshot };
      }
    } catch (error) {
      // A concurrent edit invalidates the cursor. Start with an empty page
      // set once, then leave the last complete snapshot stale until next sync.
      if (
        retrySnapshot &&
        error instanceof CloudError &&
        error.status === 409 &&
        error.message === 'snapshot_changed'
      )
        return this.collect(false);
      if (error instanceof CloudError && (error.status === 401 || error.status === 403))
        this.clear();
      throw error;
    }
  }
  start(onError: (error: unknown) => void, intervalMs = 30000) {
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 1) throw Error('invalid_interval');
    void this.stop();
    const generation = this.generation;
    const refresh = async () => {
      try {
        await this.refresh();
      } catch (error) {
        onError(error);
      }
      if (this.generation === generation && this.checkExpiry())
        this.timer = setTimeout(() => void refresh(), intervalMs);
    };
    void refresh();
  }
  stop() {
    this.generation++;
    clearTimeout(this.timer);
    return this.running;
  }
}
