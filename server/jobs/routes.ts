import { recordDiagnostics } from './index-records';
import { reindexManagement } from './management';
import { uuid } from '@tupa/schemas';
import { reindexJob, submitReindex } from '@tupa/schemas/reindex';
import { json, session } from '../api/request';
import type { CloudApp } from '../api/types';
import { rateLimit, recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform } from '../core/platform';
import { reindexQueue } from './reindex';

export function jobRoutes(app: CloudApp, platform: Platform) {
  reindexManagement(app, platform);
  recordDiagnostics(app, platform);
  const jobs = reindexQueue(platform.db);
  app.post('/v1/memory/reindex/jobs', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(platform.memory, 503, 'memory_unavailable');
    requireThat(!Object.keys(c.req.query()).length);
    const { key } = submitReindex.parse(await json(c));
    const previous = await jobs.find(p.zoneId, key);
    if (!previous) await rateLimit(platform, 'reindex-jobs', p.user, 3);
    const job = previous ?? (await jobs.submit(p.zoneId, key, true));
    await recheckPrincipal(platform, p);
    return c.json(reindexJob.parse(job), 202);
  });
  for (const method of ['get', 'delete'] as const) {
    app[method]('/v1/memory/reindex/jobs/:id', async (c) => {
      const p = c.get('principal');
      session(p);
      requireThat(!Object.keys(c.req.query()).length);
      const lookup = method === 'delete' ? jobs.cancel : jobs.get;
      const job = await lookup(p.zoneId, uuid.parse(c.req.param('id')));
      await recheckPrincipal(platform, p);
      return c.json(reindexJob.parse(job));
    });
  }
}
