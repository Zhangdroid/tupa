import { isFinancial, outstanding, purchase, repayment } from '@tupa/schemas/finance';
import type { CloudRecord } from '@tupa/schemas';
import { requireThat, type DB, type Principal } from '../core/platform';

// Validate related rows against a single generation. Records.write includes the
// generation in its conditional write, so a competing insert (including a
// second repayment) forces validation to start over on both SQLite and D1.
export async function validateDependencies(
  db: DB,
  p: Principal,
  record: CloudRecord,
  previous?: CloudRecord,
) {
  const { zoneId: zone, type, id, payload, deleted } = record;
  if (!isFinancial(type) && type !== 'tupa.participant') return;
  requireThat(
    p.scope === 'session' || (p.guest && p.scope === 'write' && type === 'tupa.purchase'),
    403,
    'financial_writer_required',
  );
  const [state] = await db.all<{ seq: number }>(
    'SELECT coalesce(max(seq),0) AS seq FROM changes WHERE zone=?',
    zone,
  );
  if (type === 'tupa.participant') {
    if (deleted) {
      const [used] = await db.all(
        `SELECT 1 FROM records r WHERE r.zone=? AND r.type='tupa.purchase' AND r.deleted=0
        AND (json_extract(r.doc,'$.payload.purchase.payer')=? OR EXISTS (
          SELECT 1 FROM json_each(r.doc,'$.payload.purchase.shares') s WHERE json_extract(s.value,'$.participant')=?)) LIMIT 1`,
        zone,
        id,
        id,
      );
      requireThat(!used, 409, 'participant_in_use');
    }
  } else if (type === 'tupa.purchase') {
    const value = purchase.parse(payload.purchase);
    if (!deleted) {
      const members = [...new Set([value.payer, ...value.shares.map((s) => s.participant)])];
      const [valid] = await db.all<{ n: number }>(
        `SELECT count(*) AS n FROM records WHERE zone=? AND type='tupa.participant'
        AND deleted=0 AND id IN (SELECT value FROM json_each(?))`,
        zone,
        JSON.stringify(members),
      );
      requireThat(valid?.n === members.length, 422, 'unknown_participant');
    }
    if (previous) {
      const [paid] = await db.all(
        `SELECT 1 FROM records WHERE zone=? AND type='tupa.repayment'
        AND json_extract(doc,'$.payload.repayment.purchaseId')=? LIMIT 1`,
        zone,
        id,
      );
      requireThat(!paid, 409, 'repayment_exists');
    }
  } else {
    requireThat(!deleted && !previous, 409, 'immutable_repayment');
    const r = repayment.parse(payload.repayment);
    const [parent] = await db.all<{ data: string }>(
      `SELECT json_extract(doc,'$.payload.purchase') AS data
      FROM records WHERE zone=? AND id=? AND type='tupa.purchase' AND deleted=0`,
      zone,
      r.purchaseId,
    );
    requireThat(parent, 422, 'invalid_purchase');
    const expense = purchase.parse(JSON.parse(parent.data));
    requireThat(
      expense.currency === r.currency &&
        expense.payer === r.to &&
        expense.shares.some((s) => s.participant === r.from),
      422,
      'invalid_repayment',
    );
    const rows = await db.all<{ data: string }>(
      `SELECT json_extract(doc,'$.payload.repayment') AS data FROM records
      WHERE zone=? AND type='tupa.repayment' AND json_extract(doc,'$.payload.repayment.purchaseId')=?
      AND json_extract(doc,'$.payload.repayment.from')=?`,
      zone,
      r.purchaseId,
      r.from,
    );
    requireThat(
      outstanding(
        r.purchaseId,
        expense,
        r.from,
        rows.map((row) => repayment.parse(JSON.parse(row.data))),
      ) >= r.minor,
      409,
      'overpayment',
    );
  }
  return state!.seq;
}
