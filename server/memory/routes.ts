import { z } from 'zod';
import type { CloudApp } from '../api/types';
import { json, session } from '../api/request';
import { rateLimit } from '../auth/credentials';
import { requireThat, type Platform } from '../core/platform';
import { coverage, searchMemory } from './search';
import { processJobs } from './jobs';
export const processInput = z.strictObject({ limit: z.number().int().min(1).max(10).default(2) });
export function memoryRoutes(app: CloudApp, platform: Platform) {
  app.post('/v1/memory/search', async (c) => {
    const p = c.get('principal');
    await rateLimit(platform, 'memory-search', p.user, 240);
    return c.json(await searchMemory(platform, p, await json(c)));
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
