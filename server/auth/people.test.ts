import { CloudError, TupaClient } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const password = 'only a disposable fixture';
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => 'worked',
    (error: unknown) =>
      error instanceof CloudError ? `${error.status} ${error.message}` : String(error),
  );

async function household() {
  const made = await fixture();
  const { client: owner, platform, transport } = made;
  Object.assign(platform, { registration: 'closed' });
  const within = ({ credentials: { accessToken } }: TupaClient, zoneId: string) =>
    new TupaClient(platform.origin, { accessToken, zoneId }, transport);
  const zone = (await owner.createZone('Trip')).id;
  const header = await within(owner, zone).create('tupa.trip', { title: 'Kyoto' });
  const link = async () =>
    (await owner.invite(zone, { label: 'Kyoto', app: 'trip', recordId: header.id })).link.split(
      '#',
    )[1]!;
  const register = async (name: string, join: string) => {
    const client = new TupaClient(platform.origin, undefined, transport);
    await client.register(`${name}@example.test`, password, { name, join });
    return { client, id: (await client.account()).id };
  };
  return { ...made, owner, within, zone, header, link, register };
}

it('lists everyone for the administrator, and says nothing about their other zones', async () => {
  const { owner, within, zone, link, register } = await household();
  const secret = await link();
  const lin = await register('lin', secret);
  const sam = await register('sam', secret);
  // Lin keeps a trip of her own, with Sam in it.
  const own = (await lin.client.createZone('Trip')).id;
  const header = await within(lin.client, own).create('tupa.trip', { title: 'Hidden trip' });
  const invite = await lin.client.invite(own, { label: 'x', app: 'trip', recordId: header.id });
  await sam.client.join(invite.link.split('#')[1]!);
  await within(lin.client, own).upload(
    await digest('a file of hers'),
    new TextEncoder().encode('a file of hers').buffer,
  );

  await lin.client.changeSettings({ face: '🦊' });

  const { items } = await owner.people();
  expect(items[0]).toMatchObject({ name: 'owner', admin: true, through: null, zones: [] });
  expect(items.find(({ id }) => id === lin.id)).toMatchObject({
    name: 'lin',
    email: 'lin@example.test',
    admin: false,
    face: '🦊',
    photo: null,
    bytes: 14,
    sharing: 1,
    zones: [{ id: zone, title: 'Kyoto' }],
    through: zone,
    leaving: false,
  });
  expect(items.find(({ id }) => id === sam.id)).toMatchObject({ sharing: 0, bytes: 0 });
  expect(JSON.stringify(items)).not.toContain('Hidden');

  // Whoever left the trip still has an account.
  await sam.client.removeMember(zone, sam.id);
  const later = (await owner.people()).items.find(({ id }) => id === sam.id);
  expect(later).toMatchObject({ zones: [], through: null });
});

it('lets nobody else see or remove people', async () => {
  const { owner, link, register, platform, transport } = await household();
  const secret = await link();
  const lin = await register('lin', secret);
  const sam = await register('sam', secret);
  expect(await failure(lin.client.people())).toBe('403 admin_required');
  expect(await failure(lin.client.personPhoto(sam.id))).toBe('403 admin_required');
  expect(await failure(lin.client.removePerson(sam.id, password))).toBe('403 admin_required');
  const created = await transport(`${platform.origin}/v1/me/tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${owner.credentials.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ label: 'Script', scope: 'write' }),
  });
  const { token } = (await created.json()) as { token: string };
  const script = new TupaClient(platform.origin, { accessToken: token }, transport);
  expect(await failure(script.people())).toMatch(/^40[13] /);
  expect((await owner.people()).items).toHaveLength(3);
});

it('removes an account with all it owns, and the links it came through', async () => {
  const { owner, within, zone, link, register, platform } = await household();
  const secret = await link();
  const lin = await register('lin', secret);
  const note = await within(lin.client, zone).create('tupa.note', { title: 'Tea', content: '' });
  const own = (await lin.client.createZone('Own')).id;
  await within(lin.client, own).upload(
    await digest('a file of hers'),
    new TextEncoder().encode('a file of hers').buffer,
  );

  expect(await failure(owner.removePerson(lin.id, 'a wrong password'))).toBe(
    '401 invalid_credentials',
  );
  const me = (await owner.account()).id;
  expect(await failure(owner.removePerson(me, password))).toBe('403 administrator_stays');
  expect(await failure(owner.removePerson('nobody', password))).toBe('404 person_not_found');

  // As if the server had stopped in the middle.
  await platform.db.run('UPDATE users SET deleting=1 WHERE id=?', lin.id);
  expect((await owner.people()).items[1]).toMatchObject({ id: lin.id, leaving: true });
  await owner.removePerson(lin.id, password);

  expect((await owner.people()).items.map(({ name }) => name)).toEqual(['owner']);
  expect(await failure(lin.client.account())).toMatch(/^401 /);
  expect(await failure(register('lin', secret))).toBe('404 invalid_invite');
  expect(await platform.db.all('SELECT 1 FROM blobs')).toEqual([]);
  // What she added to the shared trip stays there.
  expect(await within(owner, zone).get(note.id)).toMatchObject({ id: note.id, deleted: false });
});

it('leaves no way back through a link of a trip that they had left', async () => {
  const { owner, zone, link, register } = await household();
  const secret = await link();
  const lin = await register('lin', secret);
  await lin.client.removeMember(zone, lin.id);
  await owner.removePerson(lin.id, password);
  expect(await failure(register('lin', secret))).toBe('404 invalid_invite');
});

it('ends all access at once, and erases when a running upload is over', async () => {
  const { owner, link, register, platform } = await household();
  const secret = await link();
  const lin = await register('lin', secret);
  await platform.db.run(
    `INSERT INTO asset_objects(key,zone,expires,pending) SELECT 'k',z.id,?,1
     FROM zones z JOIN spaces s ON s.id=z.space WHERE s.owner=?`,
    Date.now() + 60_000,
    lin.id,
  );
  for (let again = 0; again < 2; again++)
    expect(await failure(owner.removePerson(lin.id, password))).toBe('409 deletion_blocked');
  expect((await owner.people()).items[1]).toMatchObject({ id: lin.id, leaving: true });
  expect(await failure(lin.client.account())).toMatch(/^401 /);
  expect(await failure(lin.client.login('lin@example.test', password))).toMatch(/^401 /);
  expect(await failure(register('sam', secret))).toBe('404 invalid_invite');

  await platform.db.run("DELETE FROM asset_objects WHERE key='k'");
  await owner.removePerson(lin.id, password);
  expect((await owner.people()).items).toHaveLength(1);
});
