import { scheduledItem } from '@tupa/schemas/trip';
import {
  proposalPreviewInput,
  proposalReviewInput,
  type ProposalPreviewInput,
  type ProposalReviewInput,
} from '@tupa/schemas/proposal-batch';
import { changeHints } from '../records/sync-watch';
import { uuid, type CloudRecord } from '@tupa/schemas';
import {
  builtinPatch,
  proposalGrant,
  proposalGrantInput,
  proposalInput,
  proposalQuery,
  proposalDecision,
  proposalRejection,
  proposalDetail,
  type ProposalSummary,
} from '@tupa/schemas/proposals';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import {
  day,
  digest,
  Failure,
  id,
  random,
  requireThat,
  type DB,
  type Platform,
  type Principal,
  type Statement,
} from '../core/platform';
import { declaredType } from '../apps/declarations';
import { Records } from '../records/records';
import { liveProposalGrant, ownerSession } from '../records/proposal-write';
import { audit, rateLimit, recheckPrincipal } from './credentials';

const sender = `FROM sessions g JOIN users u ON u.id=g.user AND u.deleting=0
  JOIN zones z ON z.id=g.zone JOIN spaces s ON s.id=z.space AND s.owner=g.user
  JOIN records r ON r.zone=g.zone AND r.id=json_extract(g.proposal,'$.recordId') AND r.deleted=0
    AND r.type=json_extract(g.proposal,'$.type')
    AND (r.type NOT IN ('tupa.event','tupa.booking') OR json_type(r.doc,'$.payload.itineraryV1')='object')
  WHERE g.scope='proposal' AND g.token=? AND min(g.expires,g.until_ms)>unixepoch('subsec')*1000`;

// This credential is deliberately excluded from authenticate(). An agent can
// only submit to the preselected record. Never return record data or decisions.
export function proposalSubmission(app: CloudApp, platform: Platform) {
  const { db } = platform;
  app.post('/v1/ai/proposals', async (c) => {
    const raw = c.req.header('authorization')?.match(/^Bearer (proposal_[a-f0-9]{64})$/i)?.[1];
    requireThat(raw, 401, 'proposal_token_required');
    const token = await digest(raw);
    const [row] = await db.all<{ config: string }>('SELECT g.proposal AS config ' + sender, token);
    requireThat(row, 401, 'proposal_unavailable');
    const grant = proposalGrant.parse(JSON.parse(row.config));
    requireThat(c.req.header('x-zone-id') === undefined, 403, 'zone_forbidden');
    const { requestId, patch: suggested } = proposalInput.parse(await json(c));
    const patch = grant.type.startsWith('tupa.') ? builtinPatch.parse(suggested) : suggested;
    const fields = Object.keys(patch);
    const allowed = new Set<string>(grant.fields);
    requireThat(
      fields.every((key) => allowed.has(key)),
      403,
      'field_forbidden',
    );
    await rateLimit(platform, 'proposal', grant.id, 60);
    const encoded = JSON.stringify(patch);
    // Capture the base operation inside the insert. Replaying a receipt never
    // moves that baseline forward, even if the record has since been edited.
    const [receipt] = await db.all<{ id: string }>(
      `INSERT INTO proposals(id,owner,grant_id,request_id,app,zone,record,type,fields,patch,expected_op,created)
       SELECT ?,g.user,g.device,?,?,r.zone,r.id,r.type,?,?,r.op,? ` +
        sender +
        ` ON CONFLICT(grant_id,request_id) DO UPDATE SET id=proposals.id
        WHERE proposals.patch=excluded.patch RETURNING id`,
      id(),
      requestId,
      grant.appId,
      JSON.stringify(fields),
      encoded,
      Date.now(),
      token,
    );
    requireThat(receipt, 409, 'proposal_conflict');
    return c.json({ id: receipt.id, requestId }, 201);
  });
}

const columns =
  `p.id,p.grant_id AS grantId,p.request_id AS requestId,p.app AS appId,p.zone AS zoneId,
  p.record AS recordId,p.type,p.fields,p.expected_op AS expectedOp,p.applied_op AS appliedOp,p.undo_op AS undoOp,
  p.state,p.created AS createdAt,p.decided AS decidedAt,p.undone AS undoneAt,
  p.patch IS NULL AS redacted,r.op AS currentOp,
  CASE WHEN p.type IN ('tupa.event','tupa.booking') AND p.state='pending' AND r.op=p.expected_op
    AND p.patch IS NOT NULL THEN json_patch(json_extract(r.doc,'$.payload'),p.patch) END AS schedule,` +
  liveProposalGrant +
  ' AS grantActive';
const target = ' FROM proposals p JOIN records r ON r.zone=p.zone AND r.id=p.record ';
type Row = Omit<
  ProposalSummary,
  'canApprove' | 'canUndo' | 'grantActive' | 'redacted' | 'fields'
> & {
  fields: string;
  currentOp: string;
  schedule: string | null;
  grantActive: number;
  redacted: number;
};
function summary({
  fields,
  currentOp,
  schedule,
  grantActive,
  redacted,
  ...row
}: Row): ProposalSummary {
  return {
    ...row,
    fields: proposalGrant.shape.fields.parse(JSON.parse(fields)),
    grantActive: !!grantActive,
    redacted: !!redacted,
    canApprove:
      row.state === 'pending' &&
      !!grantActive &&
      !redacted &&
      currentOp === row.expectedOp &&
      ((row.type !== 'tupa.event' && row.type !== 'tupa.booking') ||
        (!!schedule && scheduledItem.safeParse(JSON.parse(schedule)).success)),
    canUndo: row.state === 'approved' && !redacted && currentOp === row.appliedOp,
  };
}
type DetailRow = Row & { stamp: string; patch: string | null; previous: string | null };
const detailsSql =
  'SELECT ' +
  columns +
  ` ,r.stamp,p.patch, CASE WHEN p.patch IS NOT NULL THEN c.doc END AS previous` +
  target +
  `LEFT JOIN changes c ON c.zone=p.zone AND c.id=p.record AND c.op=p.expected_op `;

async function detail(db: DB, user: string, key: string) {
  const [row] = await db.all<DetailRow>(detailsSql + 'WHERE p.id=? AND p.owner=?', key, user);
  requireThat(row, 404, 'proposal_not_found');
  return parseDetail(row);
}

function parseDetail(row: DetailRow) {
  const { stamp, patch, previous, ...metadata } = row;
  const info = summary(metadata);
  requireThat(info.redacted || previous, 409, 'proposal_history_unavailable');
  const original = previous && (JSON.parse(previous) as CloudRecord).payload;
  const before = original
    ? Object.fromEntries(
        info.fields
          .filter((key) => Object.hasOwn(original, key))
          .map((key) => [key, original[key]]),
      )
    : null;
  return {
    stamp,
    info,
    data: proposalDetail.parse({ ...info, before, patch: patch ? JSON.parse(patch) : null }),
  };
}

type Selection = ReturnType<typeof parseDetail>;
type Decision = ProposalReviewInput['items'][number];

function resultState(action: Decision['action']) {
  return action === 'approve' ? 'approved' : action === 'undo' ? 'undone' : 'rejected';
}

function rejection(p: Principal, key: string): Statement {
  return [
    `UPDATE proposals AS p SET state='rejected',decided=? WHERE p.id=? AND p.owner=?
    AND p.state='pending' AND ` + ownerSession,
    Date.now(),
    key,
    p.user,
    p.token,
  ];
}

async function applyEdit(
  platform: Platform,
  p: Principal,
  { info, data, stamp }: Selection,
  action: 'approve' | 'undo',
  expectedOp: string,
  batch?: Statement[],
) {
  const approve = action === 'approve';
  if (info.state === resultState(action)) return;
  requireThat(
    (approve ? info.canApprove : info.canUndo) && data.patch && data.before,
    409,
    'proposal_conflict',
  );
  const patch = approve ? data.patch : data.before;
  const unset = approve ? [] : info.fields.filter((field) => !Object.hasOwn(patch, field));
  const records = new Records(platform.db, { ...p, zoneId: info.zoneId }, platform.catalog);
  await records.mutate(
    { id: info.recordId, op: id(), patch, unset, expected: stamp, expectedOp },
    'edit',
    { id: info.id, action, ...(batch ? { batch } : {}) },
  );
  if (!batch) changeHints(platform.db).wake(info.zoneId);
}

async function decide(
  platform: Platform,
  p: Principal,
  key: string,
  action: 'approve' | 'reject' | 'undo',
  input: unknown,
) {
  const { db } = platform;
  const next = resultState(action);
  if (action === 'reject') {
    proposalRejection.parse(input);
    await db.run(...rejection(p, key));
  } else {
    const { expectedOp } = proposalDecision.parse(input);
    const item = await detail(db, p.user, key);
    requireThat(
      expectedOp === (action === 'approve' ? item.info.expectedOp : item.info.appliedOp),
      409,
      'revision_conflict',
    );
    try {
      await applyEdit(platform, p, item, action, expectedOp);
    } catch (error) {
      // A concurrent identical decision may have won the compare-and-swap.
      if (!(error instanceof Failure && error.status === 409)) throw error;
    }
  }
  const [row] = await db.all<Row>(
    'SELECT ' + columns + target + 'WHERE p.id=? AND p.owner=?',
    key,
    p.user,
  );
  requireThat(row, 404, 'proposal_not_found');
  requireThat(row.state === next, 409, 'proposal_conflict');
  await recheckPrincipal(platform, p);
  return summary(row);
}

// A single query obtains all selected diffs in the owner's order. Never
// expand to additional pending proposals, even within the same grant.
async function selected(db: DB, p: Principal, { zoneId, appId, ids }: ProposalPreviewInput) {
  const rows = await db.all<DetailRow>(
    detailsSql +
      `JOIN json_each(?) choice ON choice.value=p.id
    WHERE p.owner=? AND p.zone=? AND p.app=? ORDER BY choice.key`,
    JSON.stringify(ids),
    p.user,
    zoneId,
    appId,
  );
  requireThat(rows.length === ids.length, 404, 'proposal_not_found');
  requireThat(
    new Set(rows.map((row) => row.recordId)).size === rows.length,
    400,
    'duplicate_target',
  );
  return rows.map(parseDetail);
}

async function reviewBatch(platform: Platform, p: Principal, input: ProposalReviewInput) {
  const { db } = platform;
  const { appId, zoneId, items } = input;
  const scope = { appId, zoneId, ids: items.map(({ id }) => id) };
  const entries = await selected(db, p, scope);
  const checks = items.map(({ id, action, expectedOp }, index) => {
    const { info } = entries[index]!;
    requireThat(
      expectedOp === (action === 'undo' ? info.appliedOp : info.expectedOp),
      409,
      'revision_conflict',
    );
    return { id, state: resultState(action), expectedOp };
  });
  const statements: Statement[] = [];
  try {
    for (const [index, { id, action, expectedOp }] of items.entries()) {
      const entry = entries[index]!;
      if (action === 'reject') {
        requireThat(
          entry.info.state === 'pending' || entry.info.state === 'rejected',
          409,
          'proposal_conflict',
        );
        statements.push(rejection(p, id));
      } else {
        await applyEdit(platform, p, entry, action, expectedOp, statements);
      }
    }
    // The ordinary guarded updates may affect zero rows on a race. This last
    // assertion also covers idempotent decisions skipped during preparation.
    statements.push([
      `INSERT INTO proposal_review_guard(valid)
       SELECT count(*)=? FROM json_each(?) choice
       JOIN proposals p ON p.id=json_extract(choice.value,'$.id')
         AND p.state=json_extract(choice.value,'$.state')
         AND CASE WHEN p.state='undone' THEN p.applied_op ELSE p.expected_op END=json_extract(choice.value,'$.expectedOp')
       WHERE p.owner=? AND p.zone=? AND p.app=? AND ` + ownerSession,
      items.length,
      JSON.stringify(checks),
      p.user,
      zoneId,
      appId,
      p.token,
    ]);
    await db.batch(statements);
    if (statements.length > 1 && items.some(({ action }) => action !== 'reject'))
      changeHints(db).wake(zoneId);
  } catch (error) {
    // An identical concurrent request may already have committed.
    if (
      !(error instanceof Failure && error.status === 409) &&
      !String(error).includes('proposal_conflict')
    )
      throw error;
  }
  const result = await selected(db, p, scope);
  requireThat(
    result.every(({ info }, i) => info.state === checks[i]!.state),
    409,
    'proposal_conflict',
  );
  await recheckPrincipal(platform, p);
  return { version: 1, items: result.map(({ info }) => info) };
}

// Mounted under the login-session-only account router.
export function proposalManagement(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.post('/proposal-grants', async (c) => {
    const p = c.get('principal');
    const { expiresInDays, ...config } = proposalGrantInput.parse(await json(c));
    const [target] = await db.all<{ type: string; doc: string; op: string }>(
      `SELECT r.type,r.doc,r.op FROM records r JOIN zones z ON z.id=r.zone
       WHERE z.space=? AND r.zone=? AND r.id=? AND r.deleted=0`,
      p.space,
      config.zoneId,
      config.recordId,
    );
    requireThat(target, 404, 'record_not_found');
    // A built-in target has a closed set of names, even before its type is considered.
    requireThat(
      !target.type.startsWith('tupa.') ||
        (config.fields.length <= 3 &&
          config.fields.every((name) => Object.hasOwn(builtinPatch.shape, name))),
    );
    const fields =
      target.type === 'tupa.note'
        ? ['title', 'content']
        : target.type === 'tupa.task'
          ? ['title', 'done']
          : (target.type === 'tupa.event' || target.type === 'tupa.booking') &&
              scheduledItem.safeParse((JSON.parse(target.doc) as CloudRecord).payload).success
            ? ['title', 'start', 'end']
            : ((await declaredType(db, config.zoneId, target.type))?.suggests ?? []);
    requireThat(
      config.fields.every((field) => fields.includes(field)),
      422,
      'invalid_proposal_target',
    );
    await rateLimit(platform, 'proposal-grant', p.user, 20);
    const now = Date.now();
    const grant = proposalGrant.parse({
      ...config,
      type: target.type,
      id: id(),
      createdAt: now,
      expiresAt: now + expiresInDays * day,
    });
    const token = 'proposal_' + random();
    const inserted = await db.run(
      `INSERT INTO sessions(token,user,device,expires,until_ms,scope,zone,created,proposal)
       SELECT ?,u.id,?,?,?,'proposal',r.zone,?,? FROM sessions a JOIN users u ON u.id=a.user
       JOIN spaces s ON s.owner=u.id JOIN zones z ON z.space=s.id
       JOIN records r ON r.zone=z.id AND r.id=? AND r.type=? AND r.op=? AND r.deleted=0
       WHERE z.id=? AND a.token=? AND a.scope='session' AND u.deleting=0
         AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000`,
      await digest(token),
      grant.id,
      grant.expiresAt,
      grant.expiresAt,
      now,
      JSON.stringify(grant),
      grant.recordId,
      grant.type,
      target.op,
      grant.zoneId,
      p.token,
    );
    requireThat(inserted, 409, 'proposal_unavailable');
    await audit(platform, p.user, 'proposal_grant_created', grant.id);
    return c.json({ ...grant, token }, 201);
  });
  me.get('/proposal-grants', async (c) => {
    const rows = await db.all<{ config: string }>(
      `SELECT proposal AS config FROM sessions
      WHERE scope='proposal' AND user=? AND min(expires,until_ms)>? ORDER BY created DESC,device`,
      c.get('principal').user,
      Date.now(),
    );
    return c.json({ items: rows.map(({ config }) => proposalGrant.parse(JSON.parse(config))) });
  });
  me.delete('/proposal-grants/:id', async (c) => {
    const key = uuid.parse(c.req.param('id'));
    const user = c.get('principal').user;
    const removed = await db.run(
      "DELETE FROM sessions WHERE scope='proposal' AND user=? AND device=?",
      user,
      key,
    );
    if (removed) await audit(platform, user, 'proposal_grant_revoked', key);
    return c.body(null, 204);
  });
  me.post('/proposals/preview', async (c) => {
    const p = c.get('principal');
    const input = proposalPreviewInput.parse(await json(c));
    const entries = await selected(db, p, input);
    await recheckPrincipal(platform, p);
    return c.json({ version: 1, items: entries.map(({ data }) => data) });
  });
  me.post('/proposals/review', async (c) =>
    c.json(
      await reviewBatch(platform, c.get('principal'), proposalReviewInput.parse(await json(c))),
    ),
  );
  me.get('/proposals', async (c) => {
    const p = c.get('principal');
    const { limit = 20, after } = proposalQuery.parse(c.req.query());
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const rows = await db.all<Row>(
      'SELECT ' +
        columns +
        target +
        'WHERE p.owner=?' +
        (after ? ' AND p.id<?' : '') +
        ' ORDER BY p.id DESC LIMIT ?',
      p.user,
      ...(after ? [after] : []),
      limit + 1,
    );
    await recheckPrincipal(platform, p);
    return c.json({
      version: 1,
      items: rows.slice(0, limit).map(summary),
      ...(rows.length > limit ? { next: rows[limit - 1]!.id } : {}),
    });
  });
  me.get('/proposals/:id', async (c) => {
    const p = c.get('principal');
    const { data } = await detail(db, p.user, uuid.parse(c.req.param('id')));
    await recheckPrincipal(platform, p);
    return c.json(data);
  });
  for (const action of ['approve', 'reject', 'undo'] as const) {
    me.post('/proposals/:id/' + action, async (c) =>
      c.json(
        await decide(
          platform,
          c.get('principal'),
          uuid.parse(c.req.param('id')),
          action,
          await json(c),
        ),
      ),
    );
  }
}
