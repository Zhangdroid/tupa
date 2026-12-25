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
    losing: [],
    through: zone,
    leaving: false,
  });
  expect(items.find(({ id }) => id === sam.id)).toMatchObject({ sharing: 0, bytes: 0 });
  expect(JSON.stringify(items)).not.toContain('Hidden');

  // A trip of hers that the administrator is in goes with her, so it has a name.
  const back = await lin.client.invite(own, { label: 'x', app: 'trip', recordId: header.id });
  await owner.join(back.link.split('#')[1]!);
  const herself = (await owner.people()).items.find(({ id }) => id === lin.id);
  expect(herself).toMatchObject({
    losing: [{ id: own, title: 'Hidden trip' }],
    zones: [{ id: zone }],
  });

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

it('lists a membership even when its custom header title is not text', async () => {
  const { owner, within, zone, register } = await household();
  const item = await within(owner, zone).create('example.collection.entry', {
    title: 42,
    name: 'Library',
  });
  const invite = await owner.invite(zone, { label: 'Library', app: 'library', recordId: item.id });
  const visitor = await register('visitor', invite.link.split('#')[1]!);
  const person = (await owner.people()).items.find(({ id }) => id === visitor.id);
  expect(person?.zones[0]?.title).toBe('Library');
});

it('leaves the account and its invitations alone if the administrator session expires during removal', async () => {
  const { owner, platform, register, link, app } = await household();
  const visitor = await register('visitor', await link());
  const batch = platform.db.batch.bind(platform.db);
  let expired = false;
  platform.db.batch = async (statements) => {
    if (!expired && statements.some(([sql]) => sql.includes('UPDATE users SET deleting=1'))) {
      expired = true;
      await platform.db.run(
        'UPDATE sessions SET expires=0 WHERE user IN (SELECT id FROM users WHERE admin=1)',
      );
    }
    return batch(statements);
  };
  // Observe one request. The SDK would automatically renew and send a new one.
  const request = await app.request('/v1/me/people/' + visitor.id, {
    method: 'DELETE',
    headers: {
      Authorization: 'Bearer ' + owner.credentials.accessToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ password }),
  });
  expect(request.status).toBe(401);
  expect(expired).toBe(true);
  expect((await visitor.client.account()).id).toBe(visitor.id);
  expect(await platform.db.all('SELECT id FROM zone_invites')).toHaveLength(1);
});

it('resumes a large removal after storage fails without repeating completed files or touching another account', async () => {
  const { owner, register, link, platform } = await household();
  const lin = await register('lin', await link());
  const { zoneId } = await lin.client.account();
  const other = (await owner.account()).zoneId;
  const { db, storage } = platform;
  await db.run(
    `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<110)
    INSERT INTO asset_objects SELECT printf('part-%03d',n),?,0,0 FROM seq`,
    zoneId,
  );
  await db.run(
    `INSERT INTO blobs(zone,hash,size,created,storage_key)
    SELECT zone,key,1,1,key FROM asset_objects WHERE zone=? AND key<>'part-110'`,
    zoneId,
  );
  await db.run(
    "INSERT INTO blobs(zone,hash,size,created) VALUES (?,'legacy',1,1),(?,'legacy',1,1)",
    zoneId,
    other,
  );
  const removed: string[] = [];
  let failed = false;
  storage.delete = async (key) => {
    if (!failed && removed.length === 103) {
      failed = true;
      throw Error('storage unavailable');
    }
    removed.push(key);
  };
  let batches = 0;
  const batch = db.batch.bind(db);
  db.batch = async (sql) => {
    if (sql.some(([query]) => query.includes('DELETE FROM blobs'))) batches++;
    await batch(sql);
  };
  expect(await failure(owner.removePerson(lin.id, password))).toBe('503 deletion_incomplete');
  expect(removed).toHaveLength(103);
  expect(await db.all('SELECT 1 FROM users WHERE id=? AND deleting=1', lin.id)).toHaveLength(1);
  await owner.removePerson(lin.id, password);
  expect(removed).toHaveLength(111);
  expect(new Set(removed).size).toBe(111);
  expect(removed).toContain(zoneId + '/legacy');
  expect(removed).toContain('part-110');
  expect(await db.all('SELECT zone,hash FROM blobs')).toEqual([{ zone: other, hash: 'legacy' }]);
  expect(await db.all('SELECT key FROM asset_objects')).toEqual([]);
  expect(batches).toBeLessThanOrEqual(4);
});

it('keeps a failed storage batch retryable and confines bulk removal to the departing account', async () => {
  const { owner, register, link, platform } = await household();
  const lin = await register('lin', await link());
  const data = new TextEncoder().encode('same content in separate accounts').buffer;
  const hash = await digest(data);
  await lin.client.upload(hash, data);
  await owner.upload(hash, data);
  const { zoneId } = await lin.client.account();
  const { storage, db } = platform;
  const keys = async () =>
    (
      await db.all<{ key: string }>(
        'SELECT key FROM asset_objects WHERE zone=? ORDER BY key',
        zoneId,
      )
    ).map(({ key }) => key);
  await db.run(
    'INSERT INTO asset_objects VALUES (?,?,0,0)',
    'assets/' + zoneId + '/' + hash + '/' + 'a'.repeat(64),
    zoneId,
  );
  const expected = await keys();
  const pages: string[][] = [];
  const remove = storage.delete.bind(storage);
  storage.deleteMany = async (page) => {
    pages.push([...page].sort());
    for (const key of page) {
      await remove(key);
      if (pages.length === 1) throw Error('interrupted');
    }
  };
  expect(await failure(owner.removePerson(lin.id, password))).toBe('503 deletion_incomplete');
  expect(await keys()).toEqual(expected);
  await owner.removePerson(lin.id, password);
  expect(pages).toEqual([expected, expected]);
  expect(await keys()).toEqual([]);
  expect(await owner.download(hash)).toEqual(data);
});
