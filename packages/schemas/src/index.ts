import { z } from 'zod';
export const uuid = z.uuidv7();
export const time = z.iso.datetime({ offset: true });
export const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().min(1).max(1024);
const location = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const title = { title: text };
const asset = { assetId: hash, mime: text.optional() };
const schemas = {
  file: { ...title, ...asset, folderId: uuid.optional() },
  folder: { ...title, folderId: uuid.optional() },
  document: { ...title, ...asset },
  photo: { ...asset, takenAt: time.optional(), location: location.optional() },
  video: { ...asset, duration: z.number().nonnegative().optional() },
  audio: { ...asset, duration: z.number().nonnegative().optional() },
  note: { ...title, content: z.string() },
  bookmark: { ...title, url: z.url({ protocol: /^https?$/ }) },
  event: { ...title, start: time, end: time.optional() },
  task: { ...title, done: z.boolean().optional() },
  reminder: { ...title, due: time },
  person: { name: text },
  contact: { name: text, email: z.email().optional() },
  place: { name: text, location: location.optional() },
  location: { location },
  email: { subject: z.string(), from: text },
  conversation: { ...title },
  message: { content: z.string() },
  trip: { ...title },
  booking: { ...title },
  expense: { amount: z.number(), currency: z.string().regex(/^[A-Z]{3}$/) },
  workout: { duration: z.number().nonnegative(), exercises: z.array(z.json()) },
  exercise: { name: text },
  tag: { name: text },
  collection: { ...title },
  relation: {
    from: uuid,
    to: uuid,
    kind: text,
    origin: z.enum(['manual', 'import', 'ai']),
    confidence: z.number().min(0).max(1).optional(),
    evidence: text.optional(),
  },
};
export const kinds = Object.keys(schemas).map((k) => 'tupa.' + k);
export const kind = z
  .string()
  .regex(/^[a-z][\w-]*(\.[a-z][\w-]*)+$/)
  .max(128)
  .refine((k) => !k.startsWith('tupa.') || kinds.includes(k));
export const payload = z.record(
  z
    .string()
    .min(1)
    .max(128)
    .refine((k) => !Object.hasOwn(Object.prototype, k) && k !== 'prototype'),
  z.json(),
);
export type Payload = z.infer<typeof payload>;
export function validate(type: string, data: Payload) {
  const shape = schemas[type.slice(5) as keyof typeof schemas];
  if (type.startsWith('tupa.') && shape) z.looseObject(shape).parse(data);
  if (data.assetId !== undefined) hash.parse(data.assetId);
  if (data.location !== undefined) location.parse(data.location);
  if (data.occurredAt !== undefined) time.parse(data.occurredAt);
  if (data.tags !== undefined) z.array(text).parse(data.tags);
  if (type === 'tupa.relation' && data.origin === 'ai')
    z.object({ confidence: z.number(), evidence: text }).parse(data);
}
export const clock = z.string().regex(/^\d{13}-\d{6}-[a-f0-9-]{36}$/);
export const mutation = z.strictObject({
  op: uuid,
  id: uuid,
  type: kind.optional(),
  source: text.optional(),
  schemaVersion: z.literal(1).optional(),
  patch: payload.default({}),
  unset: z.array(z.string().max(128)).max(128).default([]),
  deleted: z.boolean().optional(),
  clock: clock.optional(),
});
export type Mutation = z.input<typeof mutation>;
export interface CloudRecord {
  id: string;
  zoneId: string;
  type: string;
  source?: string | undefined;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  clocks: Record<string, string>;
  deleted: boolean;
  payload: Payload;
}
export function upgrade(record: CloudRecord) {
  if (record.schemaVersion !== 1) throw new Error('unsupported_schema');
  return record;
}
