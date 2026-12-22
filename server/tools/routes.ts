import { uuid } from '@tupa/schemas';
import { changeSetQuery } from '@tupa/schemas/change-sets';
import { session } from '../api/request';
import type { CloudApp } from '../api/types';
import { recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform } from '../core/platform';
import { decide, listChangeSets, readChangeSet } from './change-sets';
import { appToolSets } from './index';

/** Where a person sees what assistants suggested and changed. Only their own sign-in is accepted. */
export function changeSetRoutes(app: CloudApp, platform: Platform) {
  app.get('/v1/change-sets', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const page = await listChangeSets(platform, p, changeSetQuery.parse(c.req.query()));
    await recheckPrincipal(platform, p);
    return c.json(page);
  });
  app.get('/v1/change-sets/:id', async (c) => {
    const p = c.get('principal');
    session(p);
    const changeSet = await readChangeSet(platform, p, uuid.parse(c.req.param('id')));
    await recheckPrincipal(platform, p);
    return c.json({ changeSet });
  });
  for (const action of ['apply', 'dismiss', 'undo'] as const)
    app.post('/v1/change-sets/:id/' + action, async (c) => {
      const p = c.get('principal');
      session(p);
      const key = uuid.parse(c.req.param('id'));
      return c.json({ changeSet: await decide(platform, p, appToolSets, key, action) });
    });
}
