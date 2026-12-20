import { uuid } from '@tupa/schemas';
import { z } from 'zod';
import { json, session } from '../api/request';
import { id, requireThat } from '../core/platform';
import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';

export const zoneInput = z.object({ name: z.string().trim().min(1).max(96) });

export function zoneRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  app.get('/v1/zones', async (c) => {
    const p = c.get('principal');
    return c.json({
      items: await db.all(
        'SELECT id,name,space FROM zones WHERE space=? AND (? IS NULL OR id=?)',
        p.space,
        p.zone,
        p.zone,
      ),
    });
  });
  app.post('/v1/zones', async (c) => {
    const p = c.get('principal');
    session(p);
    const { name } = zoneInput.parse(await json(c));
    const zone = id();
    requireThat(
      await db.run('INSERT OR IGNORE INTO zones(id,space,name) VALUES(?,?,?)', zone, p.space, name),
      409,
      'zone_exists',
    );
    return c.json({ id: zone, name }, 201);
  });
  app.put('/v1/zones/:id', async (c) => {
    const p = c.get('principal');
    session(p);
    const zone = uuid.parse(c.req.param('id'));
    const { name } = zoneInput.parse(await json(c));
    const created = await db.run(
      'INSERT OR IGNORE INTO zones(id,space,name) VALUES(?,?,?)',
      zone,
      p.space,
      name,
    );
    if (!created) {
      // A lost response can be retried only by the same account with the same identity and label.
      const [same] = await db.all(
        'SELECT 1 FROM zones WHERE id=? AND space=? AND name=?',
        zone,
        p.space,
        name,
      );
      requireThat(same, 409, 'zone_exists');
      return c.json({ id: zone, name });
    }
    return c.json({ id: zone, name }, 201);
  });
}
