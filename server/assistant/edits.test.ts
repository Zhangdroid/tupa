import { it, expect } from 'vite-plus/test';
import type { ChangeSet } from '@tupa/schemas/change-sets';
import { fixture } from '../runtime/test-installation';
import { findPrincipal } from '../auth/credentials';
import { assistantTools } from './tools';

const appId = 'app.herbs',
  type = appId + '.item',
  directory = appId + '.list';
async function setup() {
  const { client, platform } = await fixture();
  const spec = {
    title: 'title',
    fields: {
      title: { type: 'text' as const, required: true },
      pots: { type: 'integer' as const },
      season: { type: 'text' as const },
    },
    creates: { directory, label: 'Herbs', fields: ['title', 'pots', 'season'] },
  };
  const install = (suggests: string[]) =>
    client.installApp({
      version: 2,
      appId,
      types: { [type]: { ...spec, suggests }, [directory]: {} },
    });
  await install(['pots', 'title', 'secret']);
  const { id: zoneId } = await client.createZone('Herbs');
  client.credentials.zoneId = zoneId;
  await client.create(directory, {});
  const a = await client.create(type, { title: 'Mint', pots: 2, secret: 'hidden' });
  const b = await client.create(type, { title: 'Basil' });
  const p = await findPrincipal(platform, client.credentials.accessToken!);
  const tools = assistantTools(platform, p);
  const call = (name: string, input: unknown) => {
    const tool = tools.find((t) => t.name === name)!;
    return tool.run(tool.input.parse(input) as never);
  };
  const change = async (id: string, values: object) => {
    const { revision } = (await call('get_record', { id })) as { revision: string };
    return { id, revision, values };
  };
  const edits = [await change(a.id, { pots: null }), await change(b.id, { pots: 3 })];
  const plan = async (batch = edits) =>
    ((await call('propose_app_edits', { appId, type, edits: batch })) as { changeSet: ChangeSet })
      .changeSet;
  const current = async () =>
    Promise.all([a, b].map(async (r) => (await client.get(r.id)).payload));
  return { client, platform, install, zoneId, a, b, edits, plan, current, call };
}
it('reviews, applies and undoes a whole batch exactly once with previous values restored', async () => {
  const { client, call, plan, current, a, b } = await setup();
  expect(await call('list_record_templates', {})).toMatchObject({
    items: [{ editableFields: ['title', 'pots'] }],
  });
  const card = await plan();
  expect(card.items).toMatchObject([
    { title: 'Mint', detail: 'pots = 2 → ∅' },
    { title: 'Basil', detail: 'pots = ∅ → 3' },
  ]);
  expect(JSON.stringify(card)).not.toContain('hidden');
  expect(await current()).toEqual([a.payload, b.payload]);
  await client.applyChangeSet(card.id);
  await client.applyChangeSet(card.id);
  expect(await current()).toEqual([
    { title: 'Mint', secret: 'hidden' },
    { title: 'Basil', pots: 3 },
  ]);
  await client.undoChangeSet(card.id);
  await client.undoChangeSet(card.id);
  expect(await current()).toEqual([a.payload, b.payload]);
  expect((await client.history(b.id)).items).toHaveLength(3);
});
it('refuses undeclared keys, missing and stale targets, invalid values and duplicates', async () => {
  const { edits, client, a, b, plan, current } = await setup();
  for (const values of [
    { season: 'May' },
    { secret: 'wrong' },
    { pots: 'one' },
    { title: null },
    { pots: 2 },
    {},
  ]) {
    await expect(plan([edits[1]!, { ...edits[0]!, values }])).rejects.toMatchObject({
      status: 422,
    });
  }
  await expect(plan([edits[0]!, edits[0]!])).rejects.toMatchObject({ status: 422 });
  expect((await client.changeSets()).items).toHaveLength(0);
  const draft = await plan();
  await client.update(b.id, { pots: 8 });
  await expect(plan()).rejects.toMatchObject({ status: 409 });
  await expect(client.applyChangeSet(draft.id)).rejects.toMatchObject({ status: 409 });
  expect(await current()).toEqual([a.payload, { title: 'Basil', pots: 8 }]);
  await client.delete(a.id);
  await expect(plan()).rejects.toMatchObject({ status: 409 });
});
it('rejects a newly shared list and a grant withdrawn during the commit', async () => {
  const { client, platform, zoneId, plan, current, a, b, install } = await setup();
  const draft = await plan();
  const share = await client.share(zoneId, 'Friend');
  await expect(client.applyChangeSet(draft.id)).rejects.toMatchObject({ status: 409 });
  await client.revoke(share.id);
  const batch = platform.db.batch.bind(platform.db);
  let changed = false;
  platform.db.batch = async (statements) => {
    if (!changed && statements.some(([sql]) => sql.includes('UPDATE change_sets SET'))) {
      changed = true;
      await install([]);
    }
    return batch(statements);
  };
  await expect(client.applyChangeSet(draft.id)).rejects.toMatchObject({ status: 409 });
  expect(changed).toBe(true);
  expect(await current()).toEqual([a.payload, b.payload]);
});
it('keeps every applied change if undo would overwrite a later edit', async () => {
  const { client, plan, current, a } = await setup();
  const draft = await plan();
  await client.applyChangeSet(draft.id);
  await client.update(a.id, { pots: 17 });
  await expect(client.undoChangeSet(draft.id)).rejects.toMatchObject({ status: 409 });
  expect(await current()).toEqual([
    { title: 'Mint', secret: 'hidden', pots: 17 },
    { title: 'Basil', pots: 3 },
  ]);
});
