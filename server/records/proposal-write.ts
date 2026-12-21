import { requireThat, type DB, type Principal, type Statement } from '../core/platform';

export interface ProposalReview {
  id: string;
  action: 'approve' | 'undo';
  // A batch review stages validated statements for one atomic commit.
  batch?: Statement[];
}

export const ownerSession = `EXISTS(SELECT 1 FROM sessions actor JOIN users u ON u.id=actor.user
  WHERE actor.scope='session' AND actor.token=? AND actor.user=p.owner AND u.deleting=0
    AND min(actor.expires,actor.until_ms)>unixepoch('subsec')*1000)`;
export const liveProposalGrant = `EXISTS(SELECT 1 FROM sessions g WHERE g.scope='proposal'
  AND g.device=p.grant_id AND g.user=p.owner AND g.zone=p.zone
  AND json_extract(g.proposal,'$.recordId')=p.record
  AND min(g.expires,g.until_ms)>unixepoch('subsec')*1000)`;

// Extend the ordinary validated, compare-and-swap record UPDATE with the
// decision predicate. The decision and audit trigger commit in the same batch.
// Only the successful write can have the fresh, server-generated operation ID.
export async function commitProposal(
  db: DB,
  actor: Principal,
  review: ProposalReview,
  record: string,
  expectedOp: string,
  op: string,
  [update, ...values]: Statement,
) {
  requireThat(actor.scope === 'session' && !actor.guest, 403, 'session_required');
  const approve = review.action === 'approve';
  const guard = approve
    ? `p.state='pending' AND p.expected_op=? AND ` + liveProposalGrant
    : `p.state='approved' AND p.applied_op=?`;
  const decision = approve
    ? "state='approved',applied_op=?,decided=?"
    : "state='undone',undo_op=?,undone=?";
  const writes: Statement[] = [
    [
      update +
        ` AND EXISTS(SELECT 1 FROM proposals p
      WHERE p.id=? AND p.owner=? AND p.zone=records.zone AND p.record=records.id
        AND p.type=records.type AND p.patch IS NOT NULL AND ` +
        ownerSession +
        ' AND ' +
        guard +
        ')',
      ...values,
      review.id,
      actor.user,
      actor.token,
      expectedOp,
    ],
    [
      `UPDATE proposals SET ` +
        decision +
        ` WHERE id=? AND owner=? AND zone=? AND record=?
      AND EXISTS(SELECT 1 FROM records WHERE zone=? AND id=? AND op=?)`,
      op,
      Date.now(),
      review.id,
      actor.user,
      actor.zoneId,
      record,
      actor.zoneId,
      record,
      op,
    ],
  ];
  if (review.batch) {
    review.batch.push(...writes);
    return 1;
  }
  await db.batch(writes);
  const [row] = await db.all(
    'SELECT 1 FROM proposals WHERE id=? AND owner=? AND (applied_op=? OR undo_op=?)',
    review.id,
    actor.user,
    op,
    op,
  );
  requireThat(row, 409, 'proposal_conflict');
  return 1;
}
