import { businessEndpoints, businessRelation } from './business';
import { projectionNote } from './projection-annotations';
import { collectionAttributes, collectionMemberKind, collectionRelation } from './collections';
import { reminderState } from './reminders';
import { worldPhoto } from './world';
import { tripDetails, itineraryDetails, scheduledItem } from './trip';
import { visitRecord, highlightRecord } from './selected';
import { financialRecords } from './finance';
import { z } from 'zod';
import { profiles } from './entities';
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
  book: { ...title },
  bookmark: { ...title, url: z.url({ protocol: /^https?$/ }) },
  event: {
    ...title,
    itineraryV1: itineraryDetails.optional(),
    start: time,
    end: time.optional(),
    entityV1: profiles.event.optional(),
  },
  task: { ...title, done: z.boolean().optional() },
  reminder: { ...title, due: time, reminderV1: reminderState.optional() },
  person: { name: text, entityV1: profiles.person.optional() },
  organization: { name: text, entityV1: profiles.organization.optional() },
  contact: { name: text, email: z.email().optional() },
  place: { name: text, location: location.optional(), entityV1: profiles.place.optional() },
  location: { location },
  email: { subject: z.string(), from: text },
  conversation: { ...title },
  message: { content: z.string() },
  trip: { ...title, tripV1: tripDetails.optional(), photo: worldPhoto.optional() },
  booking: { ...title, itineraryV1: itineraryDetails.optional() },
  expense: { amount: z.number(), currency: z.string().regex(/^[A-Z]{3}$/) },
  workout: { duration: z.number().nonnegative(), exercises: z.array(z.json()) },
  exercise: { name: text },
  tag: { name: text },
  collection: { ...title, collectionV1: collectionAttributes.optional() },
  relation: {
    from: uuid,
    to: uuid,
    kind: text,
    origin: z.enum(['manual', 'import', 'ai']),
    confidence: z.number().min(0).max(1).optional(),
    evidence: text.optional(),
  },
};
export const builtins = Object.fromEntries(
  Object.entries(schemas).map(([name, shape]) => ['tupa.' + name, z.looseObject(shape)]),
) as Record<string, z.ZodType>;
Object.assign(builtins, financialRecords, {
  'tupa.visit': visitRecord,
  'tupa.highlight': highlightRecord,
  'tupa.participant': z.strictObject({
    name: text,
    /** The face of someone, when they chose one. */
    emoji: z.string().trim().min(1).max(32).optional(),
    /** Their own photo. */
    assetId: hash.optional(),
    /** The account of this person on the server, once they joined through an invitation. */
    member: z.string().min(1).max(64).optional(),
  }),
  'tupa.projectionNote': projectionNote,
});
export const kinds = Object.keys(builtins);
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
  kind.parse(type);
  builtins[type]?.parse(data);
  if ((type === 'tupa.booking' || type === 'tupa.event') && data.itineraryV1 !== undefined)
    scheduledItem.parse(data);
  if (data.assetId !== undefined) hash.parse(data.assetId);
  if (data.location !== undefined) location.parse(data.location);
  if (data.occurredAt !== undefined) time.parse(data.occurredAt);
  if (data.tags !== undefined) z.array(text).parse(data.tags);
  if (
    type === 'tupa.relation' &&
    typeof data.kind === 'string' &&
    Object.hasOwn(businessEndpoints, data.kind)
  )
    businessRelation.parse(data);
  if (type === 'tupa.relation' && data.kind === collectionMemberKind)
    collectionRelation.parse(data);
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
  expected: clock.optional(),
  expectedOp: uuid.optional(),
});
export type Mutation = z.input<typeof mutation>;
export const recordEnvelope = z.strictObject({
  id: uuid,
  zoneId: uuid,
  type: kind,
  source: z.string().min(1).max(1024).optional(),
  schemaVersion: z.literal(1),
  createdAt: time,
  updatedAt: clock,
  updatedBy: z.string().min(1).max(256),
  clocks: z.record(z.string(), clock),
  deleted: z.boolean(),
  payload,
});
export type CloudRecord = z.infer<typeof recordEnvelope>;
export function upgrade(record: CloudRecord) {
  if (record.schemaVersion !== 1) throw new Error('unsupported_schema');
  return record;
}
