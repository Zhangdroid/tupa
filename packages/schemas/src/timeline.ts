import { z } from 'zod';
import { kind, time, uuid, type CloudRecord } from './index';

const date = z.iso.date();
const cursor = z
  .string()
  .max(130)
  .regex(/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d\.\d{3}Z)?~[a-fA-F0-9-]{36}~[0-9a-f]{64}$/);
const axis = z.enum(['recorded', 'occurred', 'day']);
const source = z.string().min(1).max(1024);
export const historyQuery = z.strictObject({
  axis: axis.default('recorded'),
  type: kind.optional(),
  source: source.optional(),
  from: z.union([date, time]).optional(),
  to: z.union([date, time]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  after: cursor.optional(),
});
export type HistoryQuery = Partial<z.output<typeof historyQuery>>;

const selectedZones = z
  .array(uuid)
  .min(1)
  .max(16)
  .refine((ids) => new Set(ids).size === ids.length);
const multiZoneCursor = z
  .string()
  .max(165)
  .regex(
    /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d\.\d{3}Z)?~[a-fA-F0-9-]{36}~[a-fA-F0-9-]{36}~[0-9a-f]{64}$/,
  );
export const multiZoneHistoryQuery = historyQuery.extend({
  zoneIds: selectedZones,
  limit: z.int().min(1).max(50).default(20),
  after: multiZoneCursor.optional(),
});
export type MultiZoneHistoryQuery = z.input<typeof multiZoneHistoryQuery>;

export const factSource = z.strictObject({
  zoneId: uuid,
  recordId: uuid,
  type: kind,
  revision: uuid,
  seq: z.int().positive(),
  source: source.optional(),
});
export const timeEvidence = z.strictObject({
  anchor: z.enum([
    'createdAt',
    'payload.occurredAt',
    'payload.takenAt',
    'payload.sentAt',
    'payload.start',
    'payload.due',
    'payload.date',
    'payload.visit.day',
    'payload.purchase.day',
    'payload.repayment.day',
    'payload.reversal.day',
    'payload.tripV1.startDay',
  ]),
  role: z.enum([
    'recorded',
    'reported',
    'captured',
    'sent',
    'scheduled',
    'due',
    'calendar',
    'plannedDay',
  ]),
  value: z.union([date, time]),
});
export const timelineEntry = z.strictObject({
  source: factSource,
  label: z.string().min(1).max(1024).optional(),
  recordedAt: time,
  occurredAt: time.optional(),
  day: date.optional(),
  evidence: z.array(timeEvidence).min(1).max(3),
});
export const historyPage = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  axis,
  items: z.array(timelineEntry).max(50),
  next: cursor.optional(),
});
export const multiZoneHistoryPage = historyPage
  .omit({ zoneId: true })
  .extend({
    zoneIds: selectedZones,
    next: multiZoneCursor.optional(),
  })
  .refine(({ zoneIds, items }) => items.every(({ source }) => zoneIds.includes(source.zoneId)));
export type MultiZoneHistoryPage = z.output<typeof multiZoneHistoryPage>;
export type FactSource = z.output<typeof factSource>;
export type TimeEvidence = z.output<typeof timeEvidence>;
export type TimelineEntry = z.output<typeof timelineEntry>;
export type HistoryPage = z.output<typeof historyPage>;

// Only explicit fields carry time information. Neither parsed prose nor HLC
// timestamps establish that an appointment actually happened.
export const instantFields = [
  ['tupa.photo', 'takenAt', 'captured'],
  ['tupa.email', 'sentAt', 'sent'],
  ['tupa.message', 'sentAt', 'sent'],
  ['tupa.event', 'start', 'scheduled'],
  ['tupa.booking', 'start', 'scheduled'],
  ['tupa.task', 'due', 'due'],
  ['tupa.reminder', 'due', 'due'],
] as const;
export const dayFields = [
  ['tupa.visit', 'visit.day', 'calendar'],
  ['tupa.purchase', 'purchase.day', 'calendar'],
  ['tupa.repayment', 'repayment.day', 'calendar'],
  ['tupa.repaymentReversal', 'reversal.day', 'calendar'],
  ['tupa.trip', 'tripV1.startDay', 'plannedDay'],
] as const;

function field(record: CloudRecord, path: string) {
  let value: unknown = record.payload;
  for (const key of path.split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function timelineFact(
  record: CloudRecord,
  revision: string,
  seq: number,
): TimelineEntry | undefined {
  if (record.deleted) return;
  const { type, createdAt, payload } = record;
  const reference = {
    zoneId: record.zoneId,
    recordId: record.id,
    type,
    revision,
    seq,
    ...(record.source ? { source: record.source } : {}),
  };
  const evidence: TimeEvidence[] = [{ anchor: 'createdAt', role: 'recorded', value: createdAt }];
  const item: TimelineEntry = {
    source: reference,
    recordedAt: new Date(createdAt).toISOString(),
    evidence,
  };
  const instant = instantFields.find(([kind]) => kind === type);
  const path = payload.occurredAt !== undefined ? 'occurredAt' : instant?.[1];
  if (path) {
    const raw = field(record, path);
    if (
      typeof raw === 'string' &&
      time.safeParse(raw).success &&
      Number.isFinite(Date.parse(raw))
    ) {
      item.occurredAt = new Date(raw).toISOString();
      evidence.push({
        anchor: `payload.${path}`,
        role: path === 'occurredAt' ? 'reported' : instant![2],
        value: raw,
      });
    }
  }
  const calendar = dayFields.find(([kind]) => kind === type);
  const datePath = calendar?.[1] ?? 'date';
  const parsed = date.safeParse(field(record, datePath));
  if (parsed.success) {
    item.day = parsed.data;
    evidence.push({
      anchor: `payload.${datePath}`,
      role: calendar?.[2] ?? 'calendar',
      value: parsed.data,
    });
  }
  const label = type === 'tupa.purchase' ? field(record, 'purchase.title') : payload.title;
  if (typeof label === 'string' && label.trim() && label.trim().length <= 1024)
    item.label = label.trim();
  return item;
}
