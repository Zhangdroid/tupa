import type { OfflineSQLite } from './offline';
import { CloudError } from './index';

type Entry = { key: string; revision: string };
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
    if (!this.checkExpiry()) throw Error('projection_unavailable');
    const items: T[] = [];
    const seen = new Set<string>();
    let cursor: Cursor | undefined;
    const { scope, id, purpose } = this.grant;
    let expires = this.grant.expiresAt;
    try {
      for (;;) {
        const page = this.schema.parse(await this.fetchPage(cursor));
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
        for (const item of page.items) {
          if (seen.has(item.key)) throw Error('duplicate_projection');
          seen.add(item.key);
          items.push(item);
        }
        if (!page.next) {
          this.db.run(
            'UPDATE tupa_projection_v1 SET expires=?,snapshot=?,items=? WHERE scope=? AND grant_id=?',
            expires,
            page.snapshot,
            JSON.stringify(items),
            scope,
            id,
          );
          this.stale = false;
          return;
        }
        if (page.next !== page.items.at(-1)?.key) throw Error('invalid_cursor');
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
