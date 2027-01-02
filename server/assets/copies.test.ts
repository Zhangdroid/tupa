import { expect, it } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';
import { digest, id, type Platform } from '../core/platform';
import { collectionMemberKind, collectionPayload } from '@tupa/schemas/collections';
import type { CopyRule } from '@tupa/schemas/copies';

async function installation() {
  const f = await fixture();
  const { client, platform, app } = f;
  const [{ id: owner }] = (await platform.db.all<{ id: string }>('SELECT id FROM users')) as [
    { id: string },
  ];
  const zone = client.credentials.zoneId!;
  const secret = 'a'.repeat(64);
  const target = {
    owner,
    id: 'nas',
    kind: 'local',
    repository: 'b'.repeat(64),
    tokenHash: await digest(secret),
  };
  const second = {
    ...target,
    id: 'remote',
    kind: 'b2',
    repository: 'c'.repeat(64),
    tokenHash: await digest('d'.repeat(64)),
  };
  (platform as Platform).copyTargets = JSON.stringify([target, second]);
  async function configure(rule: CopyRule, enabled = true, id = 'nas') {
    const { revision } = await client.copies();
    const change = { target: id, rule, enabled, revision };
    const preview = await client.changeCopies(change);
    expect(preview.applied).toBe(false);
    return client.changeCopies({ ...change, confirm: preview.confirm });
  }
  const job = (path = '', body?: object, token = secret) =>
    app.request('/v1/copy-run' + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer copy_' + token, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  async function current() {
    const { revision, zones } = (await (await job()).json()) as {
      revision: number;
      zones: { cursor: number }[];
    };
    const cursor = zones[0]!.cursor;
    const path =
      '?' + new URLSearchParams({ zone, cursor: String(cursor), revision: String(revision) });
    return { path, info: { zone, cursor, revision } };
  }
  return { ...f, owner, zone, job, current, configure, target, second };
}

it('does not copy by default and verifies only current revisions to a specific repository', async () => {
  const { client, job, current, configure, zone } = await installation();
  const note = await client.create('tupa.note', { title: 'Earlier', content: 'one' });
  const person = await client.create('tupa.person', { name: 'Private' });
  expect((await job('', undefined, '0'.repeat(64))).status).toBe(401);
  expect(await (await job()).json()).toMatchObject({ zones: [] });
  const draft = {
    target: 'nas',
    rule: { scope: 'app', app: 'note' } as const,
    enabled: true,
    revision: 0,
  };
  const preview = await client.changeCopies(draft);
  expect(preview.count).toBe(1);
  expect(await (await job()).json()).toMatchObject({ zones: [] });
  await configure(draft.rule);
  await expect(client.changeCopies({ ...draft, confirm: preview.confirm })).rejects.toThrow();
  const { path, info } = await current();
  expect(await (await job(path)).json()).toMatchObject({ items: [{ record: { id: note.id } }] });
  const receipt = { ...info, state: 'verified', snapshot: 'e'.repeat(64) };
  expect((await job('', receipt)).status).toBe(200);
  const item = async () => (await client.copies({ id: note.id })).items[0]!;
  expect((await item()).locations.map((t) => t.state)).toEqual(['verified', 'none']);
  await client.update(note.id, { title: 'Changed' });
  expect((await job('', receipt)).status).toBe(409);
  expect((await item()).locations[0]).toMatchObject({ state: 'stale', snapshot: receipt.snapshot });
  await job('', { ...(await current()).info, state: 'failed' });
  expect((await item()).locations[0]).toMatchObject({
    state: 'failed',
    snapshot: receipt.snapshot,
  });
  await configure({ scope: 'zone', zone }, true, 'remote');
  await configure({ scope: 'exclude', zone, id: person.id });
  expect((await client.copies({ id: person.id })).items[0]!.locations.map((t) => t.state)).toEqual([
    'excluded',
    'excluded',
  ]);
  expect((await job(path)).status).toBe(409);
  expect((await job(path.replace(zone, '00000000-0000-7000-8000-000000000000'))).status).toBe(404);
});

it('combines collection, item and type coverage and excludes unselected originals', async () => {
  const { client, job, current, configure, zone } = await installation();
  const note = await client.create('tupa.note', { title: 'Linked', content: 'Entry' });
  const album = await client.create('tupa.collection', collectionPayload('Family'));
  await client.create('tupa.relation', {
    kind: collectionMemberKind,
    from: album.id,
    to: note.id,
    origin: 'manual',
  });
  const rule = { scope: 'collection', zone, id: album.id } as const;
  expect((await configure(rule)).count).toBe(3);
  expect((await configure({ scope: 'item', zone, id: note.id })).count).toBe(3);
  await configure({ scope: 'type', type: 'tupa.note' });
  expect((await client.copies({ id: note.id })).items[0]!.locations[0]!.reasons).toHaveLength(3);
  await configure(rule, false);
  const { path } = await current();
  expect(await (await job(path)).json()).toMatchObject({ items: [{ record: { id: note.id } }] });
  expect((await job('/' + '1'.repeat(64) + path)).status).toBe(404);
  await client.delete(note.id);
  expect(await (await job((await current()).path)).json()).toMatchObject({
    items: [{ record: { deleted: true } }],
  });
});

it('includes all app namespaces, reads subsequent pages, and keeps the rules across new records', async () => {
  const { client, platform, zone, configure, current, job } = await installation();
  const sample = await client.create('tupa.note', { title: 'One', content: 'Text only' });
  const types = [
    'app.book.entry',
    'app.clip.article',
    'app.habits.month',
    'app.money.entry',
    'app.people.fact',
    'tupa.task',
    'tupa.photo',
    'tupa.trip',
    'tupa.person',
    'tupa.video',
    'tupa.file',
    'tupa.bookmark',
    'tupa.purchase',
    ...Array.from({ length: 21 }, () => 'app.newapp.custom'),
  ];
  await configure({ scope: 'all' });
  for (const type of types) {
    const key = id();
    await platform.db.run(
      `INSERT INTO records(zone,id,type,doc,op,stamp,occurred,deleted,search) VALUES(?,?,?,?,?,?,?,0,'')`,
      zone,
      key,
      type,
      JSON.stringify({ ...sample, id: key, type }),
      id(),
      sample.updatedAt,
      sample.createdAt,
    );
  }
  expect((await client.copies()).targets[0]?.count).toBe(35);
  const { path } = await current();
  const first = (await (await job(path)).json()) as { next: string; items: unknown[] };
  expect(first.items).toHaveLength(30);
  const second = (await (await job(path + '&after=' + first.next)).json()) as {
    next: string;
    items: unknown[];
  };
  expect(second.items).toHaveLength(5);
  expect(second.next).toBeNull();
  expect((await configure({ scope: 'app', app: 'newapp' }, true, 'remote')).count).toBe(21);
  expect((await configure({ scope: 'app', app: 'habits' }, true, 'remote')).count).toBe(22);
  expect((await configure({ scope: 'app', app: 'money' }, true, 'remote')).count).toBe(24);
});

it('isolates drive consent and receipts even if a repository is copied to another provider', async () => {
  const { platform, target, second, client, job, current, configure } = await installation();
  const drives = (first: string, other: string) => {
    (platform as Platform).copyTargets = JSON.stringify([
      { ...target, kind: first },
      { ...second, kind: other },
    ]);
  };
  drives('google-drive', 'icloud-drive');
  await client.create('tupa.person', { name: 'Ana' });
  const note = await client.create('tupa.note', { title: 'Travel', content: 'Entry' });
  expect((await client.copies()).targets.map((t) => t.kind)).toEqual([
    'google-drive',
    'icloud-drive',
  ]);
  expect(await (await job()).json()).toMatchObject({ kind: 'google-drive', zones: [] });
  expect(await (await job('', undefined, 'd'.repeat(64))).json()).toMatchObject({
    kind: 'icloud-drive',
    zones: [],
  });
  expect((await configure({ scope: 'all' })).count).toBe(2);
  expect((await configure({ scope: 'app', app: 'note' }, true, 'remote')).count).toBe(1);
  const { info } = await current();
  expect((await job('', { ...info, state: 'verified', snapshot: 'e'.repeat(64) })).status).toBe(
    200,
  );
  const item = async () => (await client.copies({ id: note.id })).items[0]!.locations;
  expect((await item()).map((l) => l.state)).toEqual(['verified', 'pending']);
  await job('', { ...info, state: 'failed' }, 'd'.repeat(64));
  expect((await client.copies()).targets.map((t) => t.problem)).toEqual([undefined, 'failed']);
  drives('icloud-drive', 'google-drive');
  expect(await (await job()).json()).toMatchObject({ kind: 'icloud-drive', zones: [] });
  expect((await item())[0]).toMatchObject({ state: 'none', snapshot: null, verified: null });
  await configure({ scope: 'all' });
  expect((await item())[0]!.state).toBe('pending');
  expect((await client.copies()).targets[0]!.current).toBe(0);
});
