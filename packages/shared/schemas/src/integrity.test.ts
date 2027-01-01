import { expect, it } from 'vite-plus/test';
import { inspectZone } from './integrity';
import { duplicateKind } from './entities';

const id = (n: number) => '01900000-0000-7000-8000-' + String(n).padStart(12, '0');
const stamp = '1767225600000-000000-' + id(0);
const record = (n: number, type: string, payload: unknown) => ({
  id: id(n),
  type: 'tupa.' + type,
  payload,
  zoneId: id(0),
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: stamp,
  updatedBy: id(0),
  schemaVersion: 1,
  clocks: {},
  deleted: false,
});
const relation = (kind: string) =>
  record(3, 'relation', { from: id(1), to: id(2), kind, origin: 'manual' });
const codes = (rows: unknown[]) => inspectZone(rows).findings.map((x) => x.code);

it('checks relation roles, typed links, source uniqueness and hidden endpoints without reporting values', () => {
  const note = record(1, 'note', { title: 'Secret', content: 'Content' });
  const book = record(2, 'book', { title: 'Reading' });
  const link = relation('tupa.entity.v1.cites');
  expect(codes([note, book, link])).toEqual([]);
  expect(codes([note, book, relation('tupa.entity.v1.author')])).toEqual(['invalid_relation']);
  expect(codes([note, book, relation('example.custom')])).toEqual([]);
  const result = inspectZone([note, { ...book, deleted: true }, link]);
  expect(result).toMatchObject({
    errors: 0,
    warnings: 1,
    findings: [{ row: 3, code: 'hidden_endpoint' }],
  });
  expect(JSON.stringify(result)).not.toContain('Secret');
  expect(JSON.stringify(result)).not.toContain(note.id);
  const visit = record(4, 'visit', {
    visit: { participantId: id(1), placeId: id(2), day: '2026-01-01' },
  });
  expect(codes([note, book, visit])).toEqual(['invalid_linked_fact']);
  expect(
    codes([
      { ...note, source: 'x' },
      { ...note, id: id(4), source: 'x', deleted: true },
    ]),
  ).toEqual(['duplicate_source']);
});

it('flags malformed duplicate assertions separately from stale clocks', () => {
  const a = record(1, 'person', { name: 'A' }),
    b = record(2, 'person', { name: 'A' });
  const bad = relation(duplicateKind);
  expect(codes([a, b, bad])).toEqual(['invalid_duplicate']);
  const good = {
    ...bad,
    source: duplicateKind + ':' + a.id + ':' + b.id,
    payload: {
      from: a.id,
      to: b.id,
      kind: duplicateKind,
      origin: 'manual',
      fromClock: stamp,
      toClock: stamp,
      fromRevision: id(8),
      toRevision: id(9),
      evidence: 'name',
    },
  };
  expect(codes([a, b, good])).toEqual([]);
  expect(codes([{ ...a, updatedAt: '1767225600001-000000-' + id(0) }, b, good])).toEqual([
    'outdated_duplicate',
  ]);
});

it('checks aggregate repayments, participant availability, reversals and currency', () => {
  const base = { day: '2026-01-01', currency: 'EUR' };
  const payer = record(1, 'participant', { name: 'One' }),
    buyer = record(2, 'participant', { name: 'Two' });
  const purchase = record(3, 'purchase', {
    purchase: {
      ...base,
      totalMinor: 100,
      payer: payer.id,
      shares: [{ participant: buyer.id, minor: 100 }],
    },
  });
  const repayment = { ...base, from: buyer.id, to: payer.id, minor: 70, purchaseId: purchase.id };
  const first = record(4, 'repayment', { repayment }),
    second = record(5, 'repayment', { repayment });
  const reversal = { ...repayment, repaymentId: first.id };
  const rows = [payer, buyer, purchase, first, second];
  expect(codes(rows)).toEqual(['inconsistent_settlement']);
  expect(codes([...rows, record(6, 'repaymentReversal', { reversal })])).toEqual([]);
  expect(
    codes([
      payer,
      buyer,
      purchase,
      first,
      record(6, 'repaymentReversal', { reversal: { ...reversal, minor: 40 } }),
    ]),
  ).toEqual(['inconsistent_settlement']);
  expect(
    codes([
      payer,
      buyer,
      purchase,
      record(7, 'repayment', { repayment: { ...repayment, currency: 'USD' } }),
    ]),
  ).toEqual(['inconsistent_settlement']);
  expect(codes([payer, purchase])).toEqual(['missing_participant']);
});

it('walks deep folder graphs without recursion and bounds findings', () => {
  const rows = Array.from({ length: 5000 }, (_, i) =>
    record(i + 1, 'folder', { title: 'F', folderId: id(i === 4999 ? 1 : i + 2) }),
  );
  expect(codes(rows)).toEqual(['folder_cycle']);
  expect(codes([rows[0]])).toEqual(['invalid_folder']);
  expect(codes([rows[0], rows[0], { ...rows[1], zoneId: id(20) }])).toEqual([
    'duplicate_id',
    'mixed_zones',
    'invalid_folder',
  ]);
  const report = inspectZone(Array.from({ length: 200 }, () => null));
  expect(report.findings).toHaveLength(100);
  expect(report).toMatchObject({ errors: 200, truncated: true });
});
