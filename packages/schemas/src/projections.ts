import { appPurpose, appProjectionFields, validProjectionItems } from './app-projections';
import { visitView, highlightView } from './selected';
import { z } from 'zod';
import { activity } from './finance';

export const bindingInput = z.strictObject({
  zoneId: z.uuidv7(),
  participantId: z.uuidv7(),
  contactId: z.uuidv7().optional(),
});
export const proofInput = z.strictObject({
  challenge: z.string().regex(/^[a-f0-9]{64}$/),
});
export const acceptance = z.strictObject({
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  zoneId: z.uuidv7(),
  participantId: z.uuidv7(),
});
export const purpose = z.enum(['finance.activity.v1', 'places.visits.v1', 'books.highlights.v1']);
export const projectionPurpose = z.union([purpose, appPurpose]);
export function projectionAuditPurpose(name: string) {
  return purpose.safeParse(name).data ?? 'app.selected.v1';
}
export const policyInput = z.strictObject({
  zoneId: z.uuidv7(),
  purpose: projectionPurpose,
  enabled: z.boolean(),
});
export const projectionInput = z.strictObject({
  bindingId: z.uuidv7(),
  purpose: projectionPurpose,
  appId: z
    .string()
    .max(128)
    .regex(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/),
  expiresInDays: z.int().min(1).max(90).default(7),
});
const opaque = z.string().regex(/^[a-f0-9]{64}$/);
export const pageInput = z
  .strictObject({
    limit: z
      .string()
      .regex(/^([1-9]|[1-9][0-9]|100)$/)
      .optional(),
    after: opaque.optional(),
    snapshot: opaque.optional(),
  })
  .refine((p) => Boolean(p.after) === Boolean(p.snapshot));

export const pageHeader = z.strictObject({
  version: z.literal(1),
  scope: opaque,
  snapshot: opaque,
  expiresAt: z.int().positive(),
  next: opaque.optional(),
});
export const entryHeader = z.strictObject({ key: opaque, revision: opaque });
export const financialPage = pageHeader.extend({
  purpose: z.literal('finance.activity.v1'),
  items: z.array(activity.extend(entryHeader.shape)),
});
export const visitPage = pageHeader.extend({
  purpose: z.literal('places.visits.v1'),
  items: z.array(visitView.extend(entryHeader.shape)),
});
export const highlightPage = pageHeader.extend({
  purpose: z.literal('books.highlights.v1'),
  items: z.array(highlightView.extend(entryHeader.shape)),
});
export const appProjectionPage = pageHeader
  .extend({
    purpose: appPurpose,
    items: z.array(appProjectionFields.extend(entryHeader.shape)),
  })
  .refine(validProjectionItems);
export type ProjectionPage =
  | z.infer<typeof appProjectionPage>
  | FinancialPage
  | z.infer<typeof visitPage>
  | z.infer<typeof highlightPage>;
export type ProjectionRequest = z.input<typeof projectionInput>;
export type ProjectionGrant = {
  id: string;
  bindingId: string;
  appId: string;
  purpose: z.infer<typeof projectionPurpose>;
  expiresAt: number;
  scope: string;
};
export type Binding = {
  id: string;
  zoneId: string;
  participantId: string;
  contactId: string | null;
  pending: boolean;
};
export type FinancialPage = z.infer<typeof financialPage>;
