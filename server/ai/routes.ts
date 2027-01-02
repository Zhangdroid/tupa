import { requireThat } from '../core/platform';
import { planInput } from '@tupa/schemas/inference';
import { rateLimit, recheckPrincipal } from '../auth/credentials';
import { z } from 'zod';
import { json } from '../api/request';
import type { Principal } from '../core/platform';
import { Records } from '../records/records';
import { list } from '../records/query';
import { mockGroundedAnswer } from './grounding';
import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';

export function aiRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  const records = (p: Principal) => new Records(db, p, platform.catalog);
  function operator(p: Principal) {
    requireThat(p.scope === 'session' && p.admin === 1, 403, 'owner_required');
  }
  app.get('/v1/ai/background', async (c) => {
    const p = c.get('principal');
    operator(p);
    requireThat(platform.memory, 503, 'memory_unavailable');
    c.header('Cache-Control', 'no-store');
    const status = await platform.memory.status(db);
    await recheckPrincipal(platform, p);
    return c.json(status);
  });
  app.get('/v1/ai/models', (c) => {
    operator(c.get('principal'));
    return c.json({ version: 1, items: platform.models?.list() ?? [] });
  });
  app.post('/v1/ai/plan', async (c) => {
    const principal = c.get('principal');
    operator(principal);
    c.header('Cache-Control', 'no-store');
    await rateLimit(platform, 'ai-plan', principal.user, 120);
    const request = planInput.parse(await json(c));
    requireThat(platform.models, 404, 'model_not_found');
    const plan = await platform.models.preview(request);
    await recheckPrincipal(platform, principal);
    return c.json(plan);
  });
  app.post('/v1/ai/invoke', async (c) => {
    const principal = c.get('principal');
    operator(principal);
    const models = platform.models;
    requireThat(models, 404, 'model_not_found');
    await rateLimit(platform, 'ai-invoke', principal.user, 60);
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(60000)]);
    return c.json(await models.invoke(await json(c), signal));
  });
  app.post('/v1/ai/preview', async (c) => {
    const r = records(c.get('principal'));
    const { question, q } = z
      .object({ question: z.string().min(1).max(256), q: z.string().max(256).optional() })
      .parse(await json(c));
    const result = await list(r, { q: q ?? question, limit: 8 });
    return c.json(mockGroundedAnswer(question, result.items, { zoneId: r.zone }));
  });
}
