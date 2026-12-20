import { z } from 'zod';

// Keep the participant, target, selection and released fields in one atomic
// value. A stale edit must never silently re-enable a withdrawn selection.
const selection = { participantId: z.uuidv7(), selected: z.boolean().optional() };
export const visitRecord = z.strictObject({
  visit: z.strictObject({ ...selection, placeId: z.uuidv7(), day: z.iso.date() }),
});
export const visitView = z.strictObject({
  place: z.string().trim().min(1).max(1024),
  day: z.iso.date(),
});

export interface LinkedFact {
  type: string;
  field: string;
  reference: string;
  target: string;
  label: string;
}
export const visits: LinkedFact = {
  type: 'tupa.visit',
  field: 'visit',
  reference: 'placeId',
  target: 'tupa.place',
  label: 'name',
};
export function linkedFact(type: string) {
  return type === visits.type ? visits : undefined;
}
