import { expect, it } from 'vite-plus/test';
import { identityPath } from '@tupa/schemas/entity-cluster';
import type { Arg } from '../core/platform';
import { fixture } from '../runtime/test-installation';

it('shows a shortest evidence path and rejects an intervening revocation', async () => {
  const { client, platform } = await fixture();
  const a = await client.create('tupa.person', { name: 'Lin' });
  const b = await client.create('tupa.person', { name: 'Lin' });
  const c = await client.create('tupa.person', { name: 'Lin' });
  for (const [left, right] of [
    [a, b],
    [b, c],
  ] as const) {
    const hint = (await client.duplicateCandidates(left.id)).items.find(
      (item) => item.otherId === right.id,
    )!;
    const { otherId, revision, otherRevision } = hint;
    await client.confirmDuplicate(left.id, { otherId, revision, otherRevision, confirm: true });
  }
  const component = await client.entityCluster(a.id);
  expect(identityPath(component, c.id)?.map((step) => step.via.parentId)).toEqual([a.id, b.id]);
  expect(identityPath(component, a.id)).toEqual([]);
  expect(identityPath(component, a.zoneId)).toBeUndefined();
  expect(() => identityPath({ ...component, items: component.items.slice(1) }, c.id)).toThrow();
  const db = platform.db;
  const all = db.all.bind(db);
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const result = await all<T>(sql, ...args);
    if (sql.startsWith('WITH edges AS')) {
      db.all = all;
      await client.removeDuplicate(a.id, b.id);
    }
    return result;
  };
  await expect(client.entityCluster(a.id)).rejects.toMatchObject({ status: 409 });
});
