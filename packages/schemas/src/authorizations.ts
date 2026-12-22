import { z } from 'zod';
import { uuid } from './index';
import { evidencePolicy, revokeAppGrantsInput } from './evidence';
import { projectionPurpose as purpose } from './projections';
import { proposalGrant } from './proposals';
import { appCredential } from './apps';

export const revokeApplicationInput = revokeAppGrantsInput.pick({ appId: true });
const credential = z.strictObject({ id: uuid, expiresAt: z.int().positive() });
const namedGrant = z.discriminatedUnion('kind', [
  credential.extend({
    kind: z.literal('evidence'),
    zoneId: uuid,
    allowMcp: z.boolean(),
    access: z.union([
      z.strictObject({ selectionCount: z.int().min(1).max(20) }),
      z.strictObject({ policy: evidencePolicy }),
    ]),
  }),
  credential.extend({ kind: z.literal('projection'), bindingId: uuid, purpose }),
  credential.extend({
    kind: z.literal('proposal'),
    zoneId: uuid,
    recordId: uuid,
    type: proposalGrant.shape.type,
    fields: proposalGrant.shape.fields,
  }),
  credential.extend({
    kind: z.literal('app'),
    zoneId: uuid,
    types: appCredential.shape.types,
    assetTypes: appCredential.shape.assetTypes,
    access: appCredential.shape.access,
    allowMemory: z.boolean(),
    allowMcp: z.boolean(),
    apps: appCredential.shape.apps,
    // Self-reported client name and the host that received the approval.
    connection: z.strictObject({ clientName: z.string(), redirectHost: z.string() }).optional(),
  }),
]);
export type NamedGrant = z.infer<typeof namedGrant>;
export const authorizations = z.strictObject({
  version: z.literal(1),
  apps: z.array(revokeApplicationInput.extend({ grants: z.array(namedGrant).min(1) })),
  personalTokens: z.array(
    credential.extend({ scope: z.enum(['read', 'write']), zoneId: uuid.nullable() }),
  ),
});
export type Authorizations = z.infer<typeof authorizations>;
