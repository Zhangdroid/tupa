import { z } from 'zod';
import { hash, uuid } from './index';
import { itineraryDetails, scheduledItem } from './trip';
import { evidenceRef } from './evidence';

const title = z.string().trim().min(1).max(1024);
const itinerary = z
  .strictObject({
    title,
    start: scheduledItem.shape.start.max(64),
    end: scheduledItem.shape.start.max(64).optional(),
    itineraryV1: z.strictObject({
      kind: itineraryDetails.shape.kind,
      timeZone: itineraryDetails.shape.timeZone,
      endTimeZone: itineraryDetails.shape.endTimeZone,
      place: itineraryDetails.shape.place,
    }),
  })
  .refine((value) => scheduledItem.safeParse(value).success);

// Only this portion may be supplied by a model. Identity, record and operation
// IDs, existing reference and the decision are chosen by the trusted client.
export const draftContent = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('tupa.note'),
    payload: z.strictObject({ title, content: z.string().max(8192) }),
  }),
  z.strictObject({
    type: z.literal('tupa.task'),
    payload: z.strictObject({ title, done: z.boolean().optional() }),
  }),
  z.strictObject({ type: z.literal('tupa.event'), payload: itinerary }),
  z.strictObject({ type: z.literal('tupa.booking'), payload: itinerary }),
]);
export const draftPlan = z.strictObject({
  version: z.literal(1),
  origin: z.string(),
  accountId: uuid,
  zoneId: uuid,
  id: uuid,
  op: uuid,
  undoOp: uuid,
  draft: draftContent,
});
export const draftPreview = draftPlan.extend({ fingerprint: hash });
export type DraftPreview = z.infer<typeof draftPreview>;
export const draftSource = z.strictObject({ grantId: uuid, ref: evidenceRef });
export type DraftSource = z.infer<typeof draftSource>;
export const draftLinkPlan = z.strictObject({ target: draftPreview, source: draftSource });
export const draftLinkPreview = draftLinkPlan.extend({ fingerprint: hash });
export type DraftLinkPreview = z.infer<typeof draftLinkPreview>;
