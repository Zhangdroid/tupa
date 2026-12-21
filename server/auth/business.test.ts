import { expect, it } from 'vite-plus/test';
import { businessLink, businessLinks } from '@tupa/schemas/business';
import { fixture } from '../runtime/test-installation';

it('derives only direct, live, typed local links from the selected snapshot', async () => {
  const { client } = await fixture();
  const book = await client.create('tupa.book', { title: 'Field guide' });
  const note = await client.create('tupa.note', { title: 'Reading', content: 'Private content' });
  const author = await client.create('tupa.person', { name: 'Author' });
  const { type, payload } = businessLink('tupa.entity.v1.cites', note, book);
  const cites = await client.create(type, payload);
  const credit = await client.create(
    type,
    businessLink('tupa.entity.v1.author', book, author, 'import').payload,
  );
  const rows = [note, book, author, cites, credit];
  expect(businessLinks(note.zoneId, note.id, rows)).toEqual([
    {
      relationId: cites.id,
      direction: 'out',
      kind: payload.kind,
      origin: 'manual',
      target: { id: book.id, type: book.type },
    },
  ]);
  expect(
    businessLinks(note.zoneId, book.id, rows)
      .map((x) => x.direction)
      .sort(),
  ).toEqual(['in', 'out']);
  for (const bad of [
    { ...book, deleted: true },
    { ...book, type: author.type },
    { ...book, zoneId: author.id },
  ]) {
    expect(() => businessLink(payload.kind, note, bad)).toThrow();
    expect(businessLinks(note.zoneId, note.id, [note, cites, bad])).toEqual([]);
  }
  expect(businessLinks(note.zoneId, note.id, [note, book, { ...cites, deleted: true }])).toEqual(
    [],
  );
});

it('uses the selected app and target type on the private reference SDK path', async () => {
  const { client } = await fixture();
  const source = await client.create('tupa.book', { title: 'Private' });
  const config = {
    zoneId: source.zoneId,
    policy: { kind: 'book.title' as const, recordTypes: ['tupa.book' as const] },
  };
  const grant = await client.createAppGrant({ ...config, appId: 'example.tasks' });
  const { ref } = (await client.previewAppGrant(config)).items[0]!;
  const zoneId = (await client.createZone('Inbox')).id;
  client.credentials.zoneId = zoneId;
  const task = await client.create('tupa.task', { title: 'Read' });
  const scope = { appId: 'example.tasks', targetType: 'tupa.task' as const };
  const { revision: op } = (await client.timelineHistory()).items[0]!.source;
  await client.addEntityReference({
    zoneId,
    entityId: task.id,
    ...scope,
    grantId: grant.id,
    ref,
    expectedTargetOp: op,
    confirm: true,
  });
  expect((await client.entityReferences(zoneId, task.id, scope)).items[0]?.value).toBe('Private');
  expect((await client.entityReferences(zoneId, task.id)).items).toEqual([]);
});
