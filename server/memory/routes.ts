import { jobRoutes } from '../jobs/routes';
import type { StoredGrant } from '@tupa/schemas/evidence';
import { audited, evidenceAccess } from '../auth/access-audit';
import { uuid } from '@tupa/schemas';
import { policyEvidence, resolveEvidence } from './evidence';
import { z } from 'zod';
import type { CloudApp } from '../api/types';
import { json, session } from '../api/request';
import { rateLimit, recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform, type Principal } from '../core/platform';
import { coverage, searchMemory } from './search';
import { appMemoryContext, searchAppMemory } from '../apps/access';
import { memoryContext } from './context';
import { processJobs } from './jobs';
export const processInput = z.strictObject({ limit: z.number().int().min(1).max(10).default(2) });
const evidencePage = z.strictObject({
  limit: z
    .string()
    .regex(/^(?:[1-9]|1[0-9]|20)$/)
    .optional(),
  after: uuid.optional(),
});
// Both transports use the same permission checks. The source comes from the
// registered handler and cannot be overridden by headers or tool arguments.
export function readEvidence(
  platform: Platform,
  p: Principal,
  grant: StoredGrant | undefined,
  source: 'http' | 'mcp',
  input: () => { limit?: number | undefined; after?: string | undefined },
) {
  requireThat(p.scope === 'evidence' && grant, 403, 'app_grant_required');
  return audited(
    platform.db,
    evidenceAccess(p, grant, source),
    async () => {
      requireThat(
        grant.zoneId === p.zoneId && (source !== 'mcp' || grant.allowMcp),
        403,
        'app_forbidden',
      );
      const { limit, after } = input();
      requireThat('policy' in grant || (limit === undefined && after === undefined));
      const page =
        'policy' in grant
          ? await policyEvidence(platform.db, p.zoneId, grant.policy, limit ?? 20, after)
          : { items: await resolveEvidence(platform.db, p.zoneId, grant.sources) };
      return { version: 1, ...page };
    },
    () => recheckPrincipal(platform, p),
  );
}
export function memoryRoutes(app: CloudApp, platform: Platform) {
  jobRoutes(app, platform);
  app.get('/v1/memory/evidence', async (c) => {
    const page = await readEvidence(
      platform,
      c.get('principal'),
      c.get('evidenceGrant'),
      'http',
      () => {
        const { limit, after } = evidencePage.parse(c.req.query());
        requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
        return { limit: limit ? Number(limit) : undefined, after };
      },
    );
    return c.json(page);
  });
  app.post('/v1/memory/search', async (c) => {
    const p = c.get('principal');
    if (p.app) return c.json(await searchAppMemory(platform, p, 'http', await json(c)));
    await rateLimit(platform, 'memory-search', p.user, 240);
    const result = await searchMemory(platform, p, await json(c));
    // A model call or vector lookup can outlive the grant that started this request.
    await recheckPrincipal(platform, p);
    return c.json(result);
  });
  app.post('/v1/memory/context', async (c) => {
    const p = c.get('principal');
    if (p.app) return c.json(await appMemoryContext(platform, p, 'http', await json(c)));
    await rateLimit(platform, 'memory-search', p.user, 240);
    const result = await memoryContext(platform, p, await json(c));
    await recheckPrincipal(platform, p);
    return c.json(result);
  });
  app.get('/v1/memory/status', async (c) =>
    c.json(await coverage(platform.db, c.get('principal').zoneId)),
  );
  app.post('/v1/memory/process', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(platform.memory, 503, 'memory_unavailable');
    const { limit } = processInput.parse(await json(c));
    return c.json(await processJobs(platform, limit, p.zoneId));
  });
  app.post('/v1/memory/reindex', async (c) => {
    const p = c.get('principal');
    session(p);
    await rateLimit(platform, 'reindex', p.user, 3);
    await platform.db.run(
      `INSERT INTO memory_jobs(zone,id,op) SELECT zone,id,op FROM records WHERE zone=? AND deleted=0
 ON CONFLICT(zone,id) DO UPDATE SET op=excluded.op,attempts=0,due=0,lease=NULL`,
      p.zoneId,
    );
    return c.json(await coverage(platform.db, p.zoneId));
  });
}
