import { expect, test } from 'vite-plus/test';
import { duplicatePreview } from '@tupa/schemas/duplicate-preview';
import type { Arg } from '../core/platform';
import { fixture } from '../runtime/test-installation';

test('a preview is bound to a single source generation, including during edge lookup', async () => {
  const {
    client,
    app,
    platform: { db },
  } = await fixture();
  const first = await client.create('tupa.person', { name: 'Same' });
  const second = await client.create('tupa.person', { name: 'SAME' });
  const preview = () =>
    app.request('/v1/entities/duplicates/preview', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + client.credentials.accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [first.id, second.id] }),
    });
  const all = db.all.bind(db);
  let changed = false;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    if (!changed && sql.includes('source IN (SELECT value FROM json_each(?)')) {
      changed = true;
      await client.update(second.id, { name: 'Different' });
    }
    return all<T>(sql, ...args);
  };
  expect((await preview()).status).toBe(409);
  expect(changed).toBe(true);
  expect(duplicatePreview.parse(await (await preview()).json())).toMatchObject({
    scanned: 1,
    items: [],
  });
});
