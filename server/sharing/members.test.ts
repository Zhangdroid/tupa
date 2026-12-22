import { TupaClient, CloudError } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { digest, id } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const password = 'only a disposable fixture';
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => 'worked',
    (error: unknown) =>
      error instanceof CloudError ? `${error.status} ${error.message}` : String(error),
  );

async function trip() {
  const made = await fixture();
  // As on a personal server: nobody can sign up without being invited.
  Object.assign(made.platform, { registration: 'closed' });
  const { client: owner, platform, transport } = made;
  const within = ({ credentials: { accessToken } }: TupaClient, zoneId: string) =>
    new TupaClient(platform.origin, { accessToken, zoneId }, transport);
  const zone = (await owner.createZone('Kyoto')).id;
  const inZone = within(owner, zone);
  const header = await inZone.create('tupa.trip', { title: 'Kyoto' });
  const link = (more: object = {}) =>
    owner.invite(zone, { label: 'Kyoto in spring', app: 'trip', recordId: header.id, ...more });
  const secret = (invite: { link: string }) => invite.link.split('#')[1]!;
  const visitor = () => new TupaClient(platform.origin, undefined, transport);
  const guest = async (name: string, join: string) => {
    const client = visitor();
    await client.register(`${name}@example.test`, password, { name, join });
    return { client, id: (await client.account()).id };
  };
  return { ...made, within, owner, zone, inZone, header, link, secret, visitor, guest };
}

it('creates an account through a link, and lets it into that zone only', async () => {
  const { app, within, owner, platform, zone, inZone, header, link, secret, visitor, guest } =
    await trip();
  const invite = await link();
  expect(invite.link).toMatch(/^https:\/\/example\.test\/join#[0-9a-f]{64}$/);
  expect(await visitor().previewJoin(secret(invite))).toEqual({
    label: 'Kyoto in spring',
    app: 'trip',
    role: 'edit',
    expires: invite.expires,
    inviter: { name: 'owner' },
    newAccounts: true,
  });
  const stored = JSON.stringify(await platform.db.all('SELECT * FROM zone_invites'));
  expect(stored).not.toContain(secret(invite));

  const { client: lin, id: linId } = await guest('lin', secret(invite));
  expect(await lin.account()).toMatchObject({ admin: false, quota: 200 * 1024 ** 2 });
  const shared = await lin.ownedRecords('tupa.trip', { shared: true });
  expect(shared.items.map(({ id }) => id)).toEqual([header.id]);
  expect(shared.zones).toEqual({ [zone]: { role: 'edit', owner: { name: 'owner' } } });
  // An app that does not know joined zones sees what it saw before.
  expect((await lin.ownedRecords('tupa.trip')).items).toEqual([]);

  // Everything a trip needs, including people and settling up.
  const there = within(lin, zone);
  const [a, b] = await Promise.all(
    ['Lin', 'Zoe'].map((name) => there.create('tupa.participant', { name })),
  );
  const purchase = await there.create('tupa.purchase', {
    purchase: {
      day: '2027-04-01',
      title: 'Dinner',
      currency: 'JPY',
      totalMinor: 1000,
      payer: a!.id,
      shares: [
        { participant: a!.id, minor: 500 },
        { participant: b!.id, minor: 500 },
      ],
    },
  });
  await there.create('tupa.repayment', {
    repayment: {
      day: '2027-04-02',
      purchaseId: purchase.id,
      from: b!.id,
      to: a!.id,
      minor: 500,
      currency: 'JPY',
    },
  });
  expect((await inZone.get(a!.id)).updatedBy).toBe(linId);
  const photo = new TextEncoder().encode('a photo').buffer;
  const hash = await digest(photo);
  await there.upload(hash, photo);
  expect(new Uint8Array(await inZone.download(hash))).toEqual(new Uint8Array(photo));

  // The trip itself stays the owner's.
  expect(await failure(there.delete(header.id))).toBe('403 owner_required');
  expect(await failure(lin.invite(zone, { label: 'x', app: 'trip', recordId: header.id }))).toBe(
    '404 zone_not_found',
  );
  expect(await failure(lin.invites(zone))).toBe('404 zone_not_found');
  // Nothing else of the owner is reachable.
  const personal = (await owner.account()).zoneId;
  const other = (await owner.createZone('Diary')).id;
  for (const closed of [personal, other, id()])
    expect(await failure(within(lin, closed).pull())).toBe('404 zone_not_found');
  const request = async (method: string, path: string, body?: object) =>
    (
      await app.request(path, {
        method,
        headers: {
          Authorization: 'Bearer ' + lin.credentials.accessToken,
          'X-Zone-Id': zone,
          'Content-Type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
    ).status;
  for (const [method, path] of [
    ['GET', '/v1/export'],
    ['GET', '/v1/assets'],
    ['GET', '/v1/zones'],
    ['GET', '/v1/assistant'],
    ['GET', '/v1/change-sets'],
    ['GET', `/v1/records/${header.id}/history`],
    ['POST', '/v1/memory/search'],
    ['POST', `/v1/assets/${hash}/downloads`],
    ['DELETE', `/v1/assets/${hash}`],
    ['POST', '/mcp'],
  ] as const)
    expect([path, await request(method, path, method === 'POST' ? {} : undefined)]).toEqual([
      path,
      403,
    ]);
});

it('lets someone with an account join, look only, leave and be removed', async () => {
  const { within, owner, platform, transport, zone, inZone, link, secret, guest } = await trip();
  const invite = await link({ role: 'view' });
  const { client: lin, id: linId } = await guest('lin', secret(invite));
  const there = within(lin, zone);
  expect(await failure(there.create('tupa.task', { title: 'Pack' }))).toBe('403 member_forbidden');
  await owner.setRole(zone, linId, 'edit');
  await there.create('tupa.task', { title: 'Pack' });
  // The link does not undo what the owner decided since, and never makes the owner a member.
  expect(await lin.join(secret(invite))).toEqual({ zoneId: zone, app: 'trip', role: 'edit' });
  expect(await owner.join(secret(invite))).toMatchObject({ role: 'owner' });
  expect((await owner.invites(zone)).items).toMatchObject([{ joined: 1, role: 'view' }]);

  const people = [
    { name: 'owner', role: 'owner', photo: null },
    { id: linId, name: 'lin', role: 'edit', photo: null },
  ];
  expect((await lin.members(zone)).items).toMatchObject(people);
  expect(JSON.stringify(await lin.members(zone))).not.toContain('@');
  await transport(new URL('/v1/me/photo', platform.origin), {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + owner.credentials.accessToken },
    body: new Uint8Array([0xff, 0xd8, 0xff, 0]),
  });
  const ownerId = (await owner.account()).id;
  expect((await lin.memberPhoto(zone, ownerId)).size).toBe(4);

  await lin.removeMember(zone, linId);
  expect(await failure(there.pull())).toBe('404 zone_not_found');
  // Whoever left on their own may come back. Whoever was removed may not.
  await lin.join(secret(invite));
  expect(await failure(lin.removeMember(zone, ownerId))).toBe('404 zone_not_found');
  await owner.removeMember(zone, linId);
  expect(await failure(there.pull())).toBe('404 zone_not_found');
  expect(await failure(lin.join(secret(invite)))).toBe('404 invalid_invite');
  expect((await lin.ownedRecords('tupa.trip', { shared: true })).items).toEqual([]);
  expect((await inZone.pull()).items.length).toBeGreaterThan(1);
});

it('ends with its time, its number of people and its owner', async () => {
  const { within, owner, platform, zone, link, secret, visitor, guest } = await trip();
  const { db } = platform;
  const register = (join: string, name: string) =>
    failure(visitor().register(`${name}@example.test`, password, { join }));
  const first = await link();
  await owner.revokeInvite(zone, first.id);
  expect(await register(secret(first), 'late')).toBe('404 invalid_invite');
  const second = await link();
  await db.run('UPDATE zone_invites SET expires=? WHERE id=?', Date.now() - 1, second.id);
  expect(await register(secret(second), 'late')).toBe('404 invalid_invite');
  expect(await failure(visitor().previewJoin(secret(second)))).toBe('404 invalid_invite');

  const third = await link();
  const { client: lin } = await guest('lin', secret(third));
  await db.run(
    `INSERT INTO users(id,email,pass,name,quota,created)
     SELECT value,value,'','',0,0 FROM json_each(?)`,
    JSON.stringify(Array.from({ length: 29 }, (_, n) => `full-${n}`)),
  );
  await db.run(
    `INSERT INTO zone_members SELECT ?,id,'edit','trip','',?,0 FROM users WHERE id LIKE 'full-%'`,
    zone,
    third.id,
  );
  expect(await register(secret(third), 'late')).toBe('404 invalid_invite');
  // Someone who is in already still gets there with it.
  expect(await lin.join(secret(third))).toMatchObject({ zoneId: zone });

  // People who were invited can invite others to their own things, but not onto the server.
  const own = (await lin.createZone('Osaka')).id;
  const record = await within(lin, own).create('tupa.trip', { title: 'Osaka' });
  const theirs = await lin.invite(own, { label: 'Osaka', app: 'trip', recordId: record.id });
  expect(await visitor().previewJoin(secret(theirs))).toMatchObject({ newAccounts: false });
  expect(await register(secret(theirs), 'late')).toBe('403 registration_closed');
  expect(await owner.join(secret(theirs))).toMatchObject({ role: 'edit' });
  const personal = (await owner.account()).zoneId;
  const note = await owner.create('tupa.note', { title: 'Mine', content: '' });
  expect(
    await failure(owner.invite(personal, { label: 'x', app: 'trip', recordId: note.id })),
  ).toBe('403 dedicated_zone_required');
});

it('stops a write that was on its way when the person was removed', async () => {
  const { within, owner, platform, zone, link, secret, guest } = await trip();
  const { client: lin, id: linId } = await guest('lin', secret(await link()));
  const { db } = platform;
  const run = db.run.bind(db);
  let removed = false;
  db.run = async (sql, ...args) => {
    if (!removed && sql.startsWith('INSERT INTO records')) {
      removed = true;
      await owner.removeMember(zone, linId);
    }
    return run(sql, ...args);
  };
  expect(await failure(within(lin, zone).create('tupa.task', { title: 'Late' }))).toMatch(/^4/);
  db.run = run;
  expect(removed).toBe(true);
  expect(await db.all("SELECT 1 FROM records WHERE type='tupa.task'")).toEqual([]);
});
