import type {
  EntityGraphView,
  EntityIdentityQuery,
  EntityRelationsQuery,
  EntityTimelineQuery,
} from '@tupa/schemas/entity-graph';

interface Queries {
  identity: EntityIdentityQuery;
  relations: EntityRelationsQuery;
  timeline: EntityTimelineQuery;
}

export function entityGraphPath<V extends EntityGraphView>(
  id: string,
  view: V,
  query?: Queries[V],
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {}))
    if (value !== undefined) params.set(key, String(value));
  return 'entities/' + encodeURIComponent(id) + '/' + view + (params.size ? '?' + params : '');
}
