import { uuid } from '@tupa/schemas';
import { policyEvidence, resolveEvidence } from './evidence';
import { z } from 'zod';
import type { CloudApp } from '../api/types';
import { json, session } from '../api/request';
import { rateLimit, recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform } from '../core/platform';
import { coverage, searchMemory } from './search';
import { processJobs } from './jobs';
export const processInput = z.strictObject({ limit: z.number().int().min(1).max(10).default(2) });
const evidencePage = z.strictObject({
  limit: z
    .string()
    .regex(/^(?:[1-9]|1[0-9]|20)$/)
    .optional(),
  after: uuid.optional(),
});
export function memoryRoutes(app: CloudApp, platform: Platform) {
  app.get('/v1/memory/evidence', async (c) => {
    const p = c.get('principal');
    const grant = c.get('evidenceGrant');
    requireThat(p.scope === 'evidence' && grant, 403, 'app_grant_required');
    const { limit, after } = evidencePage.parse(c.req.query());
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    requireThat('policy' in grant || (limit === undefined && after === undefined));
    const page =
      'policy' in grant
        ? await policyEvidence(platform.db, p.zoneId, grant.policy, Number(limit ?? 20), after)
        : { items: await resolveEvidence(platform.db, p.zoneId, grant.sources) };
    await recheckPrincipal(platform, p);
    return c.json({ version: 1, ...page });
  });
  app.post('/v1/memory/search', async (c) => {
    const p = c.get('principal');
    await rateLimit(platform, 'memory-search', p.user, 240);
    const result = await searchMemory(platform, p, await json(c));
    // A model call or vector lookup can outlive the grant that started this request.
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
