import { z } from 'zod';
import { json } from '../api/request';
import type { Principal } from '../core/platform';
import { Records } from '../records/records';
import { list } from '../records/query';
import { mockGroundedAnswer } from './providers';
import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';

export function aiRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  const records = (p: Principal) => new Records(db, p);
  app.post('/v1/ai/preview', async (c) => {
    const r = records(c.get('principal'));
    const { question, q } = z
      .object({ question: z.string().min(1).max(256), q: z.string().max(256).optional() })
      .parse(await json(c));
    const result = await list(r, { q: q ?? question, limit: 8 });
    return c.json(mockGroundedAnswer(question, result.items, { zoneId: r.zone }));
  });
}
