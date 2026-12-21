import { recordEnvelope, validate, type CloudRecord } from './index';
import { duplicateKind, validEndpoints } from './entities';
import { duplicateAssertion } from './duplicate-assertion';
import { contributions, isFinancial, purchase } from './finance';
import { settlementPreview } from './settlement';
import { linkedFact } from './selected';

type Issue =
  | 'invalid_record'
  | 'mixed_zones'
  | 'duplicate_id'
  | 'duplicate_source'
  | 'invalid_relation'
  | 'hidden_endpoint'
  | 'invalid_duplicate'
  | 'outdated_duplicate'
  | 'invalid_linked_fact'
  | 'missing_participant'
  | 'inconsistent_settlement'
  | 'invalid_folder'
  | 'folder_cycle';
type Finding = { row: number; code: Issue; severity: 'error' | 'warning' };
type Row = { n: number; record: CloudRecord };

// One complete zone snapshot, never a feed of historical revisions.
// Use record numbers and fixed codes only so a report cannot echo private inputs.
export function inspectZone(input: readonly unknown[]) {
  const findings: Finding[] = [];
  let errors = 0,
    warnings = 0;
  const report = (row: number, code: Issue, severity: Finding['severity'] = 'error') => {
    if (severity === 'error') errors++;
    else warnings++;
    if (findings.length < 100) findings.push({ row, code, severity });
  };
  const rows = new Map<string, Row>();
  const sources = new Set<string>();
  let zone: string | undefined;
  for (const [i, raw] of input.entries()) {
    const n = i + 1;
    let record: CloudRecord;
    try {
      record = recordEnvelope.parse(raw);
      validate(record.type, record.payload);
    } catch {
      report(n, 'invalid_record');
      continue;
    }
    zone ??= record.zoneId;
    if (record.zoneId !== zone) {
      report(n, 'mixed_zones');
      continue;
    }
    if (rows.has(record.id)) {
      report(n, 'duplicate_id');
      continue;
    }
    if (record.source) {
      const key = JSON.stringify([record.type, record.source]);
      if (sources.has(key)) report(n, 'duplicate_source');
      sources.add(key);
    }
    rows.set(record.id, { record, n });
  }
  const byPurchase = new Map<string, Row[]>();
  const parents = new Map<string, string>();
  for (const row of rows.values()) {
    const { record, n } = row;
    const { id, type, payload, deleted } = record;
    if (type === 'tupa.relation') {
      const { from, to, kind } = payload as Record<string, string>;
      const a = rows.get(from!)?.record,
        b = rows.get(to!)?.record;
      if (
        !a ||
        !b ||
        from === to ||
        a.type === 'tupa.relation' ||
        b.type === 'tupa.relation' ||
        !validEndpoints(kind!, a.type, b.type)
      ) {
        report(n, 'invalid_relation');
        continue;
      }
      if (!deleted && (a.deleted || b.deleted)) report(n, 'hidden_endpoint', 'warning');
      if (kind === duplicateKind || record.source?.startsWith(duplicateKind + ':')) {
        const parsed = duplicateAssertion.safeParse(payload);
        if (
          !parsed.success ||
          a.id >= b.id ||
          record.source !== duplicateKind + ':' + a.id + ':' + b.id
        )
          report(n, 'invalid_duplicate');
        else if (
          !deleted &&
          (a.updatedAt !== parsed.data.fromClock || b.updatedAt !== parsed.data.toClock)
        )
          report(n, 'outdated_duplicate', 'warning');
      }
    }
    const link = linkedFact(type);
    if (link) {
      const data = payload[link.field] as Record<string, string>;
      const member = rows.get(data.participantId!)?.record;
      const target = rows.get(data[link.reference]!)?.record;
      if (member?.type !== 'tupa.participant' || target?.type !== link.target)
        report(n, 'invalid_linked_fact');
      else if (!deleted && (member.deleted || target.deleted))
        report(n, 'hidden_endpoint', 'warning');
    }
    if (
      (type === 'tupa.folder' || type === 'tupa.file') &&
      !deleted &&
      typeof payload.folderId === 'string'
    ) {
      const parent = rows.get(payload.folderId)?.record;
      if (parent?.type !== 'tupa.folder') report(n, 'invalid_folder');
      else if (parent.deleted) report(n, 'hidden_endpoint', 'warning');
      else if (type === 'tupa.folder') parents.set(id, parent.id);
    }
    if (!isFinancial(type)) continue;
    if (type === 'tupa.purchase' && !deleted) {
      const value = purchase.parse(payload.purchase);
      if (
        [...contributions(value), ...value.shares].some(({ participant }) => {
          const member = rows.get(participant)?.record;
          return !member || member.deleted || member.type !== 'tupa.participant';
        })
      )
        report(n, 'missing_participant');
    }
    const transaction = type === 'tupa.repayment' ? payload.repayment : payload.reversal;
    const purchaseId =
      type === 'tupa.purchase' ? id : (transaction as { purchaseId: string }).purchaseId;
    const group = byPurchase.get(purchaseId) ?? [];
    group.push(row);
    byPurchase.set(purchaseId, group);
  }
  for (const [id, group] of byPurchase) {
    try {
      settlementPreview(group.map((row) => row.record));
    } catch {
      report(
        group.find((row) => row.record.id === id)?.n ?? group[0]!.n,
        'inconsistent_settlement',
      );
    }
  }
  // Walk each parent chain iteratively so deeply nested imports stay bounded.
  const checked = new Set<string>();
  for (const id of parents.keys()) {
    const path = new Set<string>();
    let cursor: string | undefined = id;
    while (cursor && !checked.has(cursor)) {
      if (path.has(cursor)) {
        report(rows.get(cursor)!.n, 'folder_cycle');
        break;
      }
      path.add(cursor);
      cursor = parents.get(cursor);
    }
    for (const item of path) checked.add(item);
  }
  return {
    version: 1,
    records: input.length,
    errors,
    warnings,
    findings,
    truncated: errors + warnings > findings.length,
  };
}
