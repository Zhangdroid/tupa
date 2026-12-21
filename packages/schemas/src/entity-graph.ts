import { z } from 'zod';
import { clock, kind, time, uuid } from './index';
import { duplicateCandidate } from './entities';

const cursor = z
  .string()
  .max(130)
  .regex(/^[A-Fa-f0-9-]{36}\.-?\d{1,16}\.[a-f0-9]{64}$/);
const direction = z.enum(['in', 'out']);
const origin = z.enum(['manual', 'import', 'ai']);
const text = z.string().min(1).max(1024);
export const entityIdentityQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  after: cursor.optional(),
});
export const entityRelationsQuery = entityIdentityQuery.extend({
  direction: direction.optional(),
  kind: text.optional(),
  origin: origin.optional(),
});
export const entityTimelineQuery = entityRelationsQuery.extend({
  from: time.optional(),
  to: time.optional(),
});
export type EntityIdentityQuery = Partial<z.output<typeof entityIdentityQuery>>;
export type EntityRelationsQuery = Partial<z.output<typeof entityRelationsQuery>>;
export type EntityTimelineQuery = Partial<z.output<typeof entityTimelineQuery>>;
export type EntityGraphView = 'identity' | 'relations' | 'timeline';

const review = z.strictObject({
  entityRevision: uuid,
  entityClock: clock,
  entitySeq: z.int().positive().optional(),
  otherRevision: uuid,
  otherClock: clock,
  otherSeq: z.int().positive().optional(),
});
export const entityGraphItem = z.strictObject({
  relationId: uuid,
  relationRevision: uuid,
  kind: text,
  direction,
  origin,
  assessment: z.enum(['confirmed', 'inferred', 'imported', 'asserted']),
  status: z.enum(['current', 'stale', 'deleted', 'revoked', 'unverified']),
  record: z.strictObject({
    id: uuid,
    type: kind,
    revision: uuid,
    label: text.optional(),
    occurredAt: time.optional(),
  }),
  evidence: text.optional(),
  confidence: z.number().min(0).max(1).optional(),
  review: review.optional(),
});
export const entityGraphPage = z.strictObject({
  entity: z.strictObject({
    zoneId: uuid,
    id: uuid,
    type: duplicateCandidate.shape.type,
    revision: uuid,
    label: text,
  }),
  items: z.array(entityGraphItem).max(50),
  next: cursor.optional(),
});
export type EntityGraphItem = z.infer<typeof entityGraphItem>;
export type EntityGraphPage = z.infer<typeof entityGraphPage>;
