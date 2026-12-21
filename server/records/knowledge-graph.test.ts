import { TupaClient } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { knowledgePath } from '@tupa/schemas/knowledge-graph';
import { entityLink } from '@tupa/schemas/entities';
import { fixture } from '../runtime/test-installation';
import type { Arg } from '../core/platform';

async function setup() {
  const { client, platform, app } = await fixture();
  const a = await client.create('tupa.person', { name: 'Ada' });
  const b = await client.create('tupa.note', { title: 'Notebook', content: 'private' });
  const c = await client.create('tupa.person', { name: 'Lin' });
  for (const person of [a, c]) {
    await client.create(
      'tupa.relation',
      entityLink('mentions', b, person, { origin: 'manual', evidence: 'Index' }),
    );
  }
  return { client, app, db: platform.db, a, b, c };
}
it('follows a note to a person with a shortest explanation and no raw contents', async () => {
  const { client, a, b, c } = await setup();
  const result = await client.knowledgeGraph(a.id);
  expect(knowledgePath(result, c.id)?.map((edge) => edge.parentId)).toEqual([a.id, b.id]);
  expect(knowledgePath(result, a.id)).toEqual([]);
  expect(knowledgePath(result, b.zoneId)).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain('private');
  expect(() => knowledgePath({ ...result, items: result.items.slice(1) }, c.id)).toThrow();
  expect((await client.knowledgeGraph(a.id, { limit: 1 })).truncated).toBe(true);
});
for (const race of ['record', 'logout']) {
  it('refuses a concurrent ' + race + ' change after the second hop', async () => {
    const { client, a, c, db, app } = await setup();
    const all = db.all.bind(db);
    let hops = 0;
    db.all = async <T>(sql: string, ...args: Arg[]) => {
      const rows = await all<T>(sql, ...args);
      if (sql.startsWith('WITH adjacent AS') && ++hops === 2) {
        if (race === 'logout') await client.logout();
        else await client.delete(c.id);
      }
      return rows;
    };
    const res = await app.request('/v1/entities/' + a.id + '/graph', {
      headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
    });
    expect(res.status).toBe(race === 'logout' ? 401 : 409);
    expect(await res.text()).not.toContain('Notebook');
    expect(hops).toBe(2);
  });
}

it('discards a pending graph response after the selected zone changes', async () => {
  const { client, a, b } = await setup();
  const graph = await client.knowledgeGraph(a.id);
  const session = { accessToken: 'example', zoneId: a.zoneId };
  const scoped = new TupaClient('https://example.test', session, async () => {
    session.zoneId = b.id;
    return Response.json(graph);
  });
  await expect(scoped.knowledgeGraph(a.id)).rejects.toThrow('graph_scope_changed');
});
