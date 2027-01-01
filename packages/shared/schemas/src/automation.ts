import { appPurpose } from './app-projections';
import { appId, fieldName } from './apps';
import { hash, uuid } from './index';
import { z } from 'zod';

const base = z.strictObject({
  id: z.uuidv7(),
  sourceType: z.enum(['tupa.booking', 'tupa.event']),
  title: z.string().trim().min(1).max(1024),
});
export const automationRule = z.discriminatedUnion('target', [
  base.extend({ target: z.literal('tupa.task') }),
  base.extend({ target: z.literal('tupa.reminder'), offsetMinutes: z.int() }),
]);

// The trusted host chooses the exact rule, record, audience and authorization
// lifetime. No wildcard, target zone, free-form payload or bearer credential.
export const automationAccess = z.strictObject({
  grantId: z.uuidv7(),
  revision: z.string().min(1).max(256),
  expiresAt: z.int().positive(),
  origin: z.string(),
  accountId: z.uuidv7(),
  zoneId: z.uuidv7(),
  recordId: z.uuidv7(),
  rule: automationRule,
});
export type AutomationAccess = z.infer<typeof automationAccess>;
export type AutomationRule = z.infer<typeof automationRule>;

// A trusted host separately authorizes reading one projected entry to suggest
// a specific personal task. The view bearer alone grants no write authority.
export const projectionAutomationAccess = automationAccess
  .omit({ recordId: true, rule: true })
  .extend({
    appId,
    purpose: appPurpose,
    scope: hash,
    key: hash,
    rule: z.strictObject({
      id: uuid,
      field: fieldName,
      equals: z.union([z.string().max(1024), z.boolean(), z.number()]),
      target: z.literal('tupa.task'),
      title: base.shape.title,
    }),
  });
export type ProjectionAutomationAccess = z.infer<typeof projectionAutomationAccess>;
