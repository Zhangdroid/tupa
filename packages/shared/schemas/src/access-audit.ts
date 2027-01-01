import { z } from 'zod';
import { evidencePolicies, revokeAppGrantsInput } from './evidence';
import { purpose } from './projections';
import { uuid } from './index';

const appId = revokeAppGrantsInput.shape.appId;
const positive = z
  .string()
  .regex(/^[1-9]\d*$/)
  .pipe(z.coerce.number<string>().int().positive());
export const accessAuditQuery = z.strictObject({
  before: positive.optional(),
  limit: positive.pipe(z.int().max(100)).optional(),
  appId: appId.optional(),
  grantId: uuid.optional(),
});
export type AccessAuditQuery = z.output<typeof accessAuditQuery>;

// Only registered, server-selected names belong here. Never accept an RPC name
// from the wire as the audit purpose.
const tools = z.enum([
  'search_memory',
  'list_memories',
  'read_shared_fields',
  'search',
  'list_records',
  'get_timeline',
  'find_people',
  'find_places',
  'list_files',
  'get_record',
  'get_related',
  'get_file',
  'create_record',
  'update_record',
  'create_relation',
  'create_note',
  'read_app',
  'propose_changes',
  'apply_changes',
  'undo_changes',
]);
export type AuditedTool = z.infer<typeof tools>;
export const accessAuditEvent = z.strictObject({
  seq: z.int().positive(),
  at: z.int().positive(),
  source: z.enum(['http', 'mcp']),
  recipient: z.enum(['evidence', 'projection', 'read', 'write', 'session', 'app']),
  appId: appId.nullable(),
  grantId: uuid.nullable(),
  purpose: z.enum([
    'fixed',
    'shared',
    ...evidencePolicies.map((entry) => entry.kind),
    'app.selected.v1',
    ...purpose.options,
    ...tools.options,
  ] as const),
  result: z.enum(['ok', 'denied', 'error']),
});
export type AccessAuditEvent = z.infer<typeof accessAuditEvent>;
export const accessAuditPage = z.strictObject({
  version: z.literal(1),
  items: z.array(accessAuditEvent).max(100),
  next: z.int().positive().optional(),
});
export type AccessAuditPage = z.infer<typeof accessAuditPage>;
