import { z } from 'zod';
import { uuid } from './index';
import { duplicateCandidate } from './entities';
import { entityGraphPage } from './entity-graph';

export const entityClusterQuery = z.strictObject({
  depth: z.coerce.number().int().min(1).max(6).default(4),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type EntityClusterQuery = Partial<z.output<typeof entityClusterQuery>>;
const member = entityGraphPage.shape.entity.pick({ id: true, revision: true, label: true }).extend({
  distance: z.int().min(1).max(6),
  assessment: z.enum(['direct', 'transitive']),
  via: z.strictObject({
    parentId: uuid,
    relationId: uuid,
    relationRevision: uuid,
    basis: duplicateCandidate.shape.basis,
  }),
});
export const entityCluster = z
  .strictObject({
    entity: entityGraphPage.shape.entity,
    items: z.array(member).max(100),
    complete: z.boolean(),
    representativeId: uuid.optional(),
  })
  .refine(({ entity, items, complete, representativeId }) => {
    const distances = new Map([[entity.id, 0]]);
    for (const item of items) {
      if (
        distances.has(item.id) ||
        distances.get(item.via.parentId) !== item.distance - 1 ||
        (item.distance === 1) !== (item.assessment === 'direct')
      )
        return false;
      distances.set(item.id, item.distance);
    }
    return representativeId === (complete ? [...distances.keys()].sort()[0] : undefined);
  });
export type EntityCluster = z.output<typeof entityCluster>;

// One shortest path back to the requested entity. Each via describes only
// the directly reviewed edge from parent to child.
export function identityPath(cluster: EntityCluster, id: string) {
  const { entity, items } = entityCluster.parse(cluster);
  const byId = new Map(items.map((item) => [item.id, item]));
  const path: EntityCluster['items'] = [];
  while (id !== entity.id) {
    const row = byId.get(id);
    if (!row) return;
    path.push(row);
    id = row.via.parentId;
  }
  return path.reverse();
}
