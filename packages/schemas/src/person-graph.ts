import { z } from 'zod';
import { uuid } from './index';
import { knowledgeGraph } from './knowledge-graph';

const person = { zoneId: uuid, personId: uuid };
export const isolatePerson = z.strictObject({ ...person, isolated: z.boolean() });
export const personGraphInput = z
  .strictObject({
    ...person,
    zoneIds: z.array(uuid).min(1).max(6),
    depth: z.int().min(1).max(3).optional(),
    limit: z.int().min(1).max(30).optional(),
  })
  .refine((x) => new Set(x.zoneIds).size === x.zoneIds.length && x.zoneIds.includes(x.zoneId));
export const personGraph = z.strictObject({
  version: z.literal(1),
  isolated: z.boolean(),
  members: z
    .array(
      z.strictObject({
        basis: z.enum(['root', 'contact_and_name']),
        graph: knowledgeGraph,
        proof: z
          .strictObject({
            contactId: uuid,
            contactRevision: uuid,
            relationId: uuid,
            relationRevision: uuid,
          })
          .optional(),
      }),
    )
    .min(1)
    .max(6),
});
export type IsolatePerson = z.infer<typeof isolatePerson>;
export type PersonGraphInput = z.infer<typeof personGraphInput>;
export type PersonGraph = z.infer<typeof personGraph>;
