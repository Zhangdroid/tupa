import { z } from 'zod';
import { uuid } from './index';
import { entityGraphPage, entityGraphItem } from './entity-graph';

export const knowledgeQuery = z.strictObject({
  depth: z.coerce.number().int().min(1).max(4).default(2),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  includeInferred: z.enum(['yes', 'no']).default('no'),
});
export type KnowledgeQuery = Partial<z.output<typeof knowledgeQuery>>;
const step = entityGraphItem.extend({
  parentId: uuid,
  depth: z.int().min(1).max(4),
  status: z.enum(['current', 'unverified']),
});
export const knowledgeGraph = z
  .strictObject({
    entity: entityGraphPage.shape.entity,
    items: z.array(step).max(100),
    truncated: z.boolean(),
  })
  .refine(({ entity, items }) => {
    const seen = new Set<string>();
    const distances = new Map([[entity.id, 0]]);
    let depth = 0;
    for (const row of items) {
      if (
        seen.has(row.relationId) ||
        row.depth < depth ||
        distances.get(row.parentId) !== row.depth - 1
      )
        return false;
      depth = row.depth;
      seen.add(row.relationId);
      if (!distances.has(row.record.id)) distances.set(row.record.id, row.depth);
    }
    return true;
  });
export type KnowledgeGraph = z.output<typeof knowledgeGraph>;

// First discovery is breadth-first. Preserve parallel links and cycles in
// the response, but choose a single shortest explanation for a target.
export function knowledgePath(result: KnowledgeGraph, id: string) {
  const { entity, items } = knowledgeGraph.parse(result);
  const path: KnowledgeGraph['items'] = [];
  const first = new Map<string, KnowledgeGraph['items'][number]>();
  for (const row of items) if (!first.has(row.record.id)) first.set(row.record.id, row);
  while (id !== entity.id) {
    const row = first.get(id);
    if (!row) return;
    path.push(row);
    id = row.parentId;
  }
  return path.reverse();
}
