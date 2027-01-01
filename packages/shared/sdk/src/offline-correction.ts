import { contributions, purchase, repayment, reversal } from '@tupa/schemas/finance';
import { linkedFact } from '@tupa/schemas/selected';
import { settlementPreview } from '@tupa/schemas/settlement';
import { validate, type CloudRecord, type Payload } from '@tupa/schemas';

export interface CorrectionPreview {
  local: CloudRecord;
  op: string;
  reason: string;
  proposed: Payload;
  dependencies: CloudRecord[];
  selected: boolean;
  paused: boolean;
}

/** Resolve dependencies from the same reviewed snapshot. Never infer participant IDs. */
export function validateCorrection(
  local: CloudRecord,
  proposed: Payload,
  get: (id: string, type: string) => CloudRecord,
  ledger: (id: string) => CloudRecord[],
) {
  validate(local.type, proposed);
  if (!local.type.startsWith('tupa.')) return { dependencies: [], selected: false };
  const link = linkedFact(local.type);
  if (link) {
    const fact = proposed[link.field] as Record<string, string | boolean>;
    const participant = get(String(fact.participantId), 'tupa.participant');
    const target = get(String(fact[link.reference]), link.target);
    return { dependencies: [participant, target], selected: fact.selected === true };
  }
  if (local.type === 'tupa.purchase') {
    const bill = purchase.parse(proposed.purchase);
    const ids = new Set([...contributions(bill), ...bill.shares].map((row) => row.participant));
    return {
      dependencies: [...ids].sort().map((id) => get(id, 'tupa.participant')),
      selected: false,
    };
  }
  const transfer =
    local.type === 'tupa.repayment'
      ? repayment.parse(proposed.repayment)
      : reversal.parse(proposed.reversal);
  const dependencies = ledger(transfer.purchaseId);
  settlementPreview([...dependencies, { ...local, payload: proposed }]);
  return { dependencies, selected: false };
}

export function rejection(error: unknown) {
  const issue = error as {
    message?: string;
    status?: number;
    failedOperation?: { index: number; id: string; op: string };
  } | null;
  if (!issue?.failedOperation || !issue.message) return;
  const valid =
    issue.status === 409
      ? ['overpayment', 'already_reversed']
      : issue.status === 422
        ? [
            'invalid_repayment',
            'invalid_reversal',
            'invalid_purchase',
            'unknown_participant',
            'invalid_fact_reference',
            'invalid_app_fields',
          ]
        : [];
  if (valid.includes(issue.message)) return { ...issue.failedOperation, reason: issue.message };
}
