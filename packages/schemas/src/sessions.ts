import { z } from 'zod';
import { revokeApplicationInput } from './authorizations';

export const sessionId = z.string().regex(/^[a-f0-9]{32}$/);
export const loginSessions = z.strictObject({
  version: z.literal(1),
  items: z.array(
    z.strictObject({
      id: sessionId,
      device: z.string(),
      // Only a device sign-in can carry a name.
      label: z.string().optional(),
      current: z.boolean(),
      createdAt: z.int(),
      accessExpiresAt: z.int(),
      expiresAt: z.int(),
      deviceSessions: z.int().positive(),
    }),
  ),
});
export type LoginSessions = z.infer<typeof loginSessions>;

const count = z.int().nonnegative();
export const authorizationImpact = revokeApplicationInput.extend({
  version: z.literal(1),
  credentials: z.strictObject({
    evidence: count,
    proposal: count,
    projection: count,
    // Present only when the group holds app credentials.
    app: count.optional(),
  }),
  privateReferences: count,
  pendingProposals: count,
});
export type AuthorizationImpact = z.infer<typeof authorizationImpact>;
