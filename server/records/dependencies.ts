import type { CloudRecord } from '@tupa/schemas';
import { linkedFact } from '@tupa/schemas/selected';
import { requireThat, type Principal, type DB } from '../core/platform';
import { validateFinancialWrite } from '../finance/writes';

export async function validateDependencies(
  db: DB,
  p: Principal,
  r: CloudRecord,
  prev?: CloudRecord,
) {
  const link = linkedFact(r.type);
  if (!link) return validateFinancialWrite(db, p, r, prev);
  requireThat(p.scope === 'session', 403, 'session_required');
  const value = r.payload[link.field] as Record<string, string>;
  // Preserve references to tombstones on archive restore. Only live linked
  // targets participate in reads and a removed participant loses its binding.
  const [state] = await db.all<{ seq: number }>(
    `SELECT (SELECT coalesce(max(seq),0) FROM changes WHERE zone=?) AS seq
    FROM records subject JOIN records target ON target.zone=subject.zone
    WHERE subject.zone=? AND subject.type='tupa.participant' AND subject.id=? AND target.type=? AND target.id=?`,
    r.zoneId,
    r.zoneId,
    value.participantId!,
    link.target,
    value[link.reference]!,
  );
  requireThat(state, 422, 'invalid_fact_reference');
  return state.seq;
}
