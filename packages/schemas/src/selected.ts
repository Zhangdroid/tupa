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

const passage = {
  page: z.int().positive().optional(),
  excerpt: z
    .string()
    .min(1)
    .max(1200)
    .refine((text) => Boolean(text.trim())),
};
export const highlightRecord = z.strictObject({
  highlight: z.strictObject({ ...selection, bookId: z.uuidv7(), ...passage }),
});
export const highlightView = z.strictObject({
  book: z.string().trim().min(1).max(1024),
  ...passage,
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
export const highlights: LinkedFact = {
  type: 'tupa.highlight',
  field: 'highlight',
  reference: 'bookId',
  target: 'tupa.book',
  label: 'title',
};
export function linkedFact(type: string) {
  return [visits, highlights].find((link) => link.type === type);
}
