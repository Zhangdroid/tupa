import { expect, test } from 'vite-plus/test';
import type { CloudRecord } from './index';
import { timelineFact, timelineEntry } from './timeline';

const id = '0195da02-8dc0-7fab-8691-9e8fd6b30f0a';
const record: CloudRecord = {
  id,
  zoneId: id,
  source: 'fixture',
  createdAt: '2026-05-01T01:00:00+09:00',
  updatedAt: '1764547200000-000001-' + id,
  updatedBy: id,
  clocks: {},
  type: 'tupa.event',
  payload: { title: 'Tentative', start: '2026-05-04T00:00:00Z' },
  deleted: false,
  schemaVersion: 1,
};
test('a structured occurrence takes priority over the planned start', () => {
  const fact = (row: CloudRecord) => timelineEntry.parse(timelineFact(row, id, 3));
  expect(fact(record).recordedAt).toBe('2026-04-30T16:00:00.000Z');
  expect(fact(record).evidence[1]?.role).toBe('scheduled');
  const occurredAt = '2026-05-04T00:02:00Z';
  const revised = fact({ ...record, payload: { ...record.payload, occurredAt } });
  expect(revised.occurredAt).toBe('2026-05-04T00:02:00.000Z');
  expect(revised.evidence[1]).toEqual({
    role: 'reported',
    anchor: 'payload.occurredAt',
    value: occurredAt,
  });
  expect(timelineFact({ ...record, deleted: true }, id, 4)).toBeUndefined();
});
test('business dates keep their calendar precision and do not infer an instant from HLC or arbitrary fields', () => {
  const day = '2026-02-14';
  for (const [type, field] of [
    ['tupa.visit', 'visit'],
    ['tupa.purchase', 'purchase'],
    ['tupa.repayment', 'repayment'],
    ['tupa.repaymentReversal', 'reversal'],
  ] as const) {
    const item = timelineEntry.parse(
      timelineFact(
        { ...record, type, payload: { [field]: { day }, start: '2026-02-14T00:00:00Z' } },
        id,
        1,
      ),
    );
    expect(item.day).toBe(day);
    expect(item.occurredAt).toBeUndefined();
    expect(item.evidence[1]).toEqual({
      anchor: 'payload.' + field + '.day',
      role: 'calendar',
      value: day,
    });
  }
  const unzoned = timelineFact(
    { ...record, type: 'tupa.email', payload: { sentAt: '2026-03-01T00:00:00' } },
    id,
    1,
  );
  expect(unzoned?.occurredAt).toBeUndefined();
});
