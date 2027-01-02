import { copyChange, copyQuery, copyResult } from '@tupa/schemas/copies';
import { type CloudApp } from '../api/types';
import { json, session } from '../api/request';
import { recheckPrincipal } from '../auth/credentials';
import { digest, equal, requireThat, type Platform } from '../core/platform';
import {
  appTypes,
  binding,
  checkRule,
  destinations,
  planFor,
  repositoryKey,
  rulesFor,
  selection,
  totals,
  zonesFor,
  type Target,
} from './copy-plan';
import { readAsset } from './routes';
import type { Statement } from '../storage/contracts';

const pageSize = 30;
function owned(p: Parameters<typeof session>[0]) {
  session(p);
  requireThat(!p.guest && !p.member && !p.app && !p.zone, 403, 'owner_required');
}
interface Item {
  id: string;
  type: string;
  title: string | null;
  asset: string | null;
  deleted: number;
  excluded: number;
  reasons: string;
  op: string;
  receipt: string | null;
  verified: number | null;
  snapshot: string | null;
  state: string | null;
  at: number | null;
}

export function copyRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;
  app.get('/v1/copies', async (c) => {
    const p = c.get('principal');
    owned(p);
    const q = copyQuery.parse(c.req.query());
    const zones = await zonesFor(db, p.user);
    const zone = q.zone ?? p.zoneId;
    requireThat(
      zones.some((z) => z.id === zone),
      404,
      'zone_not_found',
    );
    const plan = await planFor(db, p.user);
    const all = destinations(platform.copyTargets).filter((t) => t.owner === p.user);
    const targets = [];
    const items = new Map<
      string,
      {
        id: string;
        type: string;
        title: string;
        asset: boolean;
        deleted: boolean;
        locations: unknown[];
      }
    >();
    for (const t of all.length ? all : [undefined]) {
      const rules = t ? rulesFor(plan, t) : [];
      if (t) {
        const [problem] = await db.all<{ state: 'failed' | 'blocked' }>(
          `SELECT state FROM copy_runs WHERE repository=? AND revision=?
            AND state IN ('failed','blocked') ORDER BY at DESC LIMIT 1`,
          repositoryKey(t),
          plan.revision,
        );
        targets.push({
          id: t.id,
          kind: t.kind,
          rules,
          problem: problem?.state,
          ...(await totals(db, t, rules)),
        });
      }
      const { sql, args } = selection(p.user, rules);
      const rows = await db.all<Item>(
        sql +
          `
        SELECT r.id,r.type,r.asset,r.deleted,r.op,r.reasons,r.excluded,
          substr(coalesce(r.doc->>'$.payload.title',r.doc->>'$.payload.name',r.doc->>'$.payload.text',
            r.doc->>'$.payload.filename',r.doc->>'$.payload.purchase.title'),1,96) title,
          b.verified,b.snapshot,b.op receipt,j.state,j.at
        FROM candidates r LEFT JOIN copy_receipts b ON b.repository=? AND b.zone=r.zone AND b.id=r.id
          LEFT JOIN copy_runs j ON j.repository=? AND j.zone=r.zone
        WHERE r.zone=? AND r.id>? AND (? IS NULL OR r.id=?) AND (? IS NULL OR r.type=?)
          AND (?='' OR instr(lower(r.doc), lower(?))>0)
        ORDER BY r.id LIMIT ?`,
        ...args,
        t ? repositoryKey(t) : '',
        t ? repositoryKey(t) : '',
        zone,
        q.after ?? '',
        q.id ?? null,
        q.id ?? null,
        q.type ?? null,
        q.type ?? null,
        q.search ?? '',
        q.search ?? '',
        pageSize + 1,
      );
      for (const row of rows) {
        if (!items.has(row.id))
          items.set(row.id, {
            id: row.id,
            type: row.type,
            title: row.title || row.id,
            deleted: !!row.deleted,
            asset: !!row.asset,
            locations: [],
          });
        if (!t) continue;
        const reasons = (JSON.parse(row.reasons) as number[]).map((i) => rules[i]!);
        const state = row.excluded
          ? 'excluded'
          : !reasons.length
            ? 'none'
            : row.receipt === row.op
              ? 'verified'
              : row.state &&
                  row.state !== 'verified' &&
                  row.state !== 'empty' &&
                  (row.state === 'failed' ||
                    row.state === 'blocked' ||
                    Date.now() - (row.at ?? 0) < 3600000)
                ? row.state
                : row.verified
                  ? 'stale'
                  : 'pending';
        items.get(row.id)!.locations.push({
          target: t.id,
          state,
          reasons,
          verified: row.verified,
          snapshot: row.snapshot,
        });
      }
    }
    await recheckPrincipal(platform, p);
    const values = [...items.values()];
    c.header('Cache-Control', 'private, no-store');
    return c.json({
      revision: plan.revision,
      zone,
      zones: zones.map(({ id, name }) => ({ id, name })),
      apps: await appTypes(db, p.user),
      targets,
      records: platform.names?.records ?? 'SQLite',
      files: platform.names?.files ?? 'Local',
      place: platform.host?.place ?? 'local',
      items: values.slice(0, pageSize),
      next: values.length > pageSize ? values[pageSize - 1]!.id : null,
    });
  });
  app.post('/v1/copies', async (c) => {
    const p = c.get('principal');
    owned(p);
    const input = copyChange.parse(await json(c));
    const t = destinations(platform.copyTargets).find(
      (t) => t.owner === p.user && t.id === input.target,
    );
    requireThat(t, 404, 'destination_not_found');
    const plan = await planFor(db, p.user);
    requireThat(input.revision === plan.revision, 409, 'plan_changed');
    const rule = input.rule;
    if (input.enabled) await checkRule(db, p.user, rule);
    const key = rule.scope === 'exclude' ? 'excluded' : binding(t);
    const rules = (plan.rules[key] ?? []).filter((r) => JSON.stringify(r) !== JSON.stringify(rule));
    if (input.enabled) rules.push(rule);
    plan.rules[key] = rules;
    const affected =
      rule.scope === 'exclude'
        ? destinations(platform.copyTargets).filter((other) => other.owner === p.user)
        : [t];
    let count = 0,
      bytes = 0;
    for (const other of affected) {
      const estimate = await totals(db, other, rulesFor(plan, other));
      count += estimate.count;
      bytes += estimate.bytes;
    }
    const data = JSON.stringify(plan.rules);
    const confirm = await digest(
      JSON.stringify([p.user, key, affected.map(binding), plan.revision, data, count, bytes]),
    );
    if (input.confirm) {
      requireThat(input.confirm === confirm, 409, 'plan_changed');
      await recheckPrincipal(platform, p);
      const changed = await db.run(
        `INSERT INTO copy_plans(owner,revision,rules) SELECT ?,?,?
        WHERE coalesce((SELECT revision FROM copy_plans WHERE owner=?),0)=?
        ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,rules=excluded.rules`,
        p.user,
        plan.revision + 1,
        data,
        p.user,
        plan.revision,
      );
      requireThat(changed, 409, 'plan_changed');
      plan.revision++;
    }
    return c.json({ revision: plan.revision, count, bytes, confirm, applied: !!input.confirm });
  });
}

async function runner(platform: Platform, authorization?: string) {
  const secret = authorization?.match(/^Bearer copy_([a-f0-9]{64})$/)?.[1];
  requireThat(secret, 401, 'unauthorized');
  const hash = await digest(secret);
  const t = destinations(platform.copyTargets).find((t) => equal(t.tokenHash, hash));
  requireThat(t, 401, 'unauthorized');
  return t;
}
async function access(
  platform: Platform,
  t: Target,
  zone: string,
  revision: number,
  cursor: number,
) {
  const plan = await planFor(platform.db, t.owner);
  const z = (await zonesFor(platform.db, t.owner)).find((z) => z.id === zone);
  requireThat(z, 404, 'zone_not_found');
  requireThat(plan.revision === revision && cursor === z.cursor, 409, 'source_changed');
  return selection(t.owner, rulesFor(plan, t));
}

// Runner credentials cannot read arbitrary records, change the owner's policy or restore into it.
export function runnerRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;
  app.get('/v1/copy-run', async (c) => {
    const t = await runner(platform, c.req.header('authorization'));
    c.header('Cache-Control', 'private, no-store');
    const { zone, after, revision, cursor } = c.req.query();
    if (!zone) {
      const plan = await planFor(db, t.owner);
      const rules = rulesFor(plan, t);
      const zones = rules.some((r) => r.scope !== 'exclude') ? await zonesFor(db, t.owner) : [];
      const runs = await db.all<{ zone: string; cursor: number; revision: number; state: string }>(
        'SELECT zone,cursor,revision,state FROM copy_runs WHERE repository=?',
        repositoryKey(t),
      );
      return c.json({
        repository: t.repository,
        kind: t.kind,
        revision: plan.revision,
        zones: zones.map(({ id, cursor }) => ({
          id,
          cursor,
          pending: !runs.some(
            (r) =>
              r.zone === id &&
              (r.state === 'verified' || r.state === 'empty') &&
              r.cursor === cursor &&
              r.revision === plan.revision,
          ),
        })),
      });
    }
    const { sql, args } = await access(platform, t, zone, Number(revision), Number(cursor));
    const rows = await db.all<{ doc: string; size: number | null; id: string }>(
      sql +
        `
      SELECT r.id,r.doc,b.size FROM chosen r LEFT JOIN blobs b ON b.zone=r.zone AND b.hash=r.asset
      WHERE r.zone=? AND r.id>? ORDER BY r.id LIMIT ?`,
      ...args,
      zone,
      after ?? '',
      pageSize,
    );
    await access(platform, t, zone, Number(revision), Number(cursor));
    return c.json({
      items: rows.map(({ doc, size }) => ({ record: JSON.parse(doc), size })),
      next: rows.length === pageSize ? rows.at(-1)!.id : null,
    });
  });
  app.get('/v1/copy-run/:hash', async (c) => {
    const t = await runner(platform, c.req.header('authorization'));
    const { zone, revision, cursor } = c.req.query();
    const hash = c.req.param('hash');
    requireThat(zone && /^[a-f0-9]{64}$/.test(hash));
    const { sql, args } = await access(platform, t, zone, Number(revision), Number(cursor));
    requireThat(
      (
        await db.all(
          sql + ' SELECT 1 FROM chosen WHERE zone=? AND asset=? LIMIT 1',
          ...args,
          zone,
          hash,
        )
      ).length,
      404,
      'asset_not_found',
    );
    const response = await readAsset(platform, zone, hash, c.req.raw);
    try {
      await access(platform, t, zone, Number(revision), Number(cursor));
      return response;
    } catch (error) {
      await response.body?.cancel().catch(() => {});
      throw error;
    }
  });
  app.post('/v1/copy-run', async (c) => {
    const t = await runner(platform, c.req.header('authorization'));
    const { zone, revision, cursor, state, snapshot } = copyResult.parse(await json(c));
    const { sql, args } = await access(platform, t, zone, revision, cursor);
    const at = Date.now();
    const guard = `coalesce((SELECT revision FROM copy_plans WHERE owner=?),0)=?
      AND coalesce((SELECT max(seq) FROM changes WHERE zone=?),0)=?`;
    const values = [t.owner, revision, zone, cursor] as const;
    requireThat(state !== 'verified' || snapshot);
    await db.batch([
      ...(state === 'verified' && snapshot
        ? [
            [
              sql +
                `
        INSERT OR REPLACE INTO copy_receipts(repository,zone,id,op,verified,snapshot)
        SELECT ?,zone,id,op,?,? FROM chosen WHERE zone=? AND ` +
                guard,
              ...args,
              repositoryKey(t),
              at,
              snapshot,
              zone,
              ...values,
            ] as Statement,
          ]
        : []),
      [
        `INSERT OR REPLACE INTO copy_runs(repository,zone,state,at,revision,cursor)
          SELECT ?,?,?,?,?,? WHERE ` + guard,
        repositoryKey(t),
        zone,
        state,
        at,
        revision,
        cursor,
        ...values,
      ],
    ]);
    await access(platform, t, zone, revision, cursor);
    return c.json({ ok: true });
  });
}
