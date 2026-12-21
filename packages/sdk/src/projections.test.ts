import { expect, it } from 'vite-plus/test';
import { DatabaseSync } from 'node:sqlite';
import { financialPage } from '@tupa/schemas/projections';
import { balances } from '@tupa/schemas/finance';
import { ProjectionCache } from './projections';
import { sqliteDriver } from './offline';

it('keeps independent scopes, drops revoked data and marks offline totals incomplete', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const key = (digit: string) => digit.repeat(64);
    const open = (digit: string, paid: number, entry = digit, purpose = 'finance.activity.v1') => {
      const grant = { id: digit, purpose, scope: key(digit), expiresAt: Date.now() + 60000 };
      return new ProjectionCache(
        sqliteDriver(db),
        grant,
        async () => ({
          purpose,
          version: 1,
          scope: grant.scope,
          expiresAt: grant.expiresAt,
          snapshot: key('d'),
          items: [
            {
              key: key(entry),
              revision: key('f'),
              kind: 'purchase',
              day: '2026-12-20',
              currency: 'JPY',
              spendingMinor: 3000,
              cashDeltaMinor: paid ? -paid : 0,
              balanceDeltaMinor: paid - 3000,
            },
          ],
        }),
        financialPage,
      );
    };
    const trip = open('a', 12000);
    const home = open('b', 0);
    expect(ProjectionCache.combine([]).complete).toBe(false);
    expect(ProjectionCache.combine([trip, home]).items).toEqual([]);
    await Promise.all([trip.refresh(), home.refresh()]);
    const view = ProjectionCache.combine([trip, home]);
    expect(view.complete).toBe(true);
    expect(balances(view.items).get('JPY')).toEqual({
      spendingMinor: 6000n,
      cashDeltaMinor: -12000n,
      balanceDeltaMinor: 6000n,
    });
    const stale = ProjectionCache.combine([trip, open('b', 0)]);
    expect(stale.complete).toBe(false);
    expect(stale.sources.map((s) => s.state)).toEqual(['ready', 'stale']);
    expect(() => ProjectionCache.combine([trip, trip])).toThrow('duplicate_projection_scope');
    expect(() => ProjectionCache.combine([trip, open('e', 0, 'e', 'places.visits.v1')])).toThrow(
      'mixed_projection_purposes',
    );
    const collision = open('c', 0, 'a');
    await collision.refresh();
    expect(() => ProjectionCache.combine([trip, collision])).toThrow('duplicate_projection_entry');
    trip.clear();
    const result = ProjectionCache.combine([trip, home]);
    expect(result.complete).toBe(false);
    expect(result.sources[0]).toEqual({ scope: key('a'), state: 'unavailable', items: [] });
    expect(balances(result.items).get('JPY')?.balanceDeltaMinor).toBe(-3000n);
  } finally {
    db.close();
  }
});
