import { z } from 'zod';
import { targetId } from './backups';

const uuid = z.uuidv7();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const name = z.string().regex(/^[a-z][\w-]*(\.[a-z][\w-]*)+$/);
export const copyRule = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('all') }),
  z.strictObject({ scope: z.literal('zone'), zone: uuid }),
  z.strictObject({ scope: z.literal('type'), type: name }),
  z.strictObject({ scope: z.literal('app'), app: targetId }),
  z.strictObject({ scope: z.enum(['collection', 'item', 'exclude']), zone: uuid, id: uuid }),
]);
export type CopyRule = z.infer<typeof copyRule>;
export const copyChange = z.strictObject({
  target: targetId,
  rule: copyRule,
  enabled: z.boolean(),
  revision: z.int().nonnegative(),
  confirm: hash.optional(),
});
export type CopyChange = z.infer<typeof copyChange>;
export const copyPreview = z.object({
  revision: z.int(),
  count: z.int(),
  bytes: z.int(),
  confirm: hash,
  applied: z.boolean(),
});
export const copyQuery = z.strictObject({
  zone: uuid.optional(),
  after: uuid.optional(),
  id: uuid.optional(),
  type: name.optional(),

  search: z.string().max(128).optional(),
});
export type CopyQuery = z.infer<typeof copyQuery>;
export const copyState = z.enum(['empty', 'copying', 'checking', 'failed', 'blocked', 'verified']);
const location = z.object({
  target: targetId,
  reasons: z.array(copyRule),
  state: z.enum([
    'none',
    'excluded',
    'pending',
    'copying',
    'checking',
    'failed',
    'blocked',
    'verified',
    'stale',
  ]),
  verified: z.int().nullable(),
  snapshot: hash.nullable(),
});
export const copyView = z.object({
  revision: z.int(),
  zone: uuid,
  records: z.string(),
  files: z.string(),
  place: z.string(),
  zones: z.array(z.object({ id: uuid, name: z.string() })),
  apps: z.record(targetId, z.array(name)),
  targets: z.array(
    z.object({
      id: targetId,
      kind: z.enum(['local', 's3', 'b2', 'r2', 'ovh', 'google-drive', 'icloud-drive']),
      rules: z.array(copyRule),
      count: z.int(),
      bytes: z.int(),
      current: z.int(),
      problem: z.enum(['failed', 'blocked']).optional(),
    }),
  ),
  items: z.array(
    z.object({
      id: uuid,
      type: name,
      title: z.string(),
      deleted: z.boolean(),
      asset: z.boolean(),
      locations: z.array(location),
    }),
  ),
  next: uuid.nullable(),
});
export type CopyView = z.infer<typeof copyView>;
export const copyResult = z.strictObject({
  zone: uuid,
  revision: z.int(),
  cursor: z.int(),
  state: copyState,
  snapshot: hash.optional(),
});
