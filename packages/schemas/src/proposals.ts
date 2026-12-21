import { z } from 'zod';
import { uuid } from './index';
import { revokeAppGrantsInput } from './evidence';

const type = z.enum(['tupa.note', 'tupa.task', 'tupa.event', 'tupa.booking']);
const fields = z
  .array(z.enum(['title', 'content', 'done', 'start', 'end']))
  .min(1)
  .max(3)
  .refine((names) => new Set(names).size === names.length);
const target = revokeAppGrantsInput.extend({ recordId: uuid, fields });
export const proposalGrantInput = target.extend({
  expiresInDays: z.int().min(1).max(90).default(7),
});
export type ProposalGrantInput = z.input<typeof proposalGrantInput>;
export const proposalGrant = target.extend({
  id: uuid,
  type,
  createdAt: z.int(),
  expiresAt: z.int(),
});
export type ProposalGrant = z.infer<typeof proposalGrant>;

const instant = z.iso
  .datetime({ offset: true })
  .max(64)
  .refine((value) => Number.isFinite(Date.parse(value)));
const patch = z
  .strictObject({
    title: z.string().trim().min(1).max(1024).optional(),
    content: z.string().max(8192).optional(),
    done: z.boolean().optional(),
    start: instant.optional(),
    end: instant.optional(),
  })
  .refine((value) => Object.keys(value).length > 0)
  .refine(({ start, end }) => !start || !end || Date.parse(start) <= Date.parse(end));
export const proposalInput = z.strictObject({ requestId: uuid, patch });
export type ProposalInput = z.input<typeof proposalInput>;
export const proposalReceipt = z.strictObject({ id: uuid, requestId: uuid });
export type ProposalReceipt = z.infer<typeof proposalReceipt>;
export const proposalDecision = z.strictObject({ expectedOp: uuid });
export const proposalRejection = z.strictObject({});
export const proposalQuery = z.strictObject({
  after: uuid.optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .pipe(z.coerce.number<string>().int().max(50))
    .optional(),
});
export type ProposalQuery = z.output<typeof proposalQuery>;

export const proposalSummary = target.extend({
  id: uuid,
  requestId: uuid,
  grantId: uuid,
  type,
  state: z.enum(['pending', 'approved', 'rejected', 'undone']),
  expectedOp: uuid,
  appliedOp: uuid.nullable(),
  undoOp: uuid.nullable(),
  createdAt: z.int(),
  decidedAt: z.int().nullable(),
  undoneAt: z.int().nullable(),
  grantActive: z.boolean(),
  redacted: z.boolean(),
  canApprove: z.boolean(),
  canUndo: z.boolean(),
});
export type ProposalSummary = z.infer<typeof proposalSummary>;
export const proposalPage = z.strictObject({
  version: z.literal(1),
  items: z.array(proposalSummary).max(50),
  next: uuid.optional(),
});
export type ProposalPage = z.infer<typeof proposalPage>;
export const proposalDetail = proposalSummary.extend({
  patch: patch.nullable(),
  // Original values can predate the proposal size limits. Missing keys were unset.
  before: z
    .strictObject({
      title: z.string().optional(),
      content: z.string().optional(),
      done: z.boolean().optional(),
      start: z.string().optional(),
      end: z.string().optional(),
    })
    .nullable(),
});
export type ProposalDetail = z.infer<typeof proposalDetail>;
