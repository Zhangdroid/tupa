import { TupaClient, CloudError } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { digest, id, type Arg } from '../core/platform';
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
    `INSERT INTO zone_members(zone,user,role,app,record,invite,joined) SELECT ?,id,'edit','trip','',?,0 FROM users WHERE id LIKE 'full-%'`,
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

it('counts everyone a link ever let in, so leaving never frees a place', async () => {
  const { owner, platform, zone, link, secret, visitor, guest } = await trip();
  const invite = await link();
  const { client: lin, id: linId } = await guest('lin', secret(invite));
  await platform.db.run('UPDATE zone_invites SET joined=29');
  await guest('last', secret(invite));
  await lin.removeMember(zone, linId);
  expect(
    await failure(visitor().register('more@example.test', password, { join: secret(invite) })),
  ).toBe('404 invalid_invite');
  expect((await owner.invites(zone)).items).toMatchObject([{ joined: 30 }]);
});

it('keeps earlier versions and deleted content with the owner', async () => {
  const { app, within, zone, inZone, link, secret, guest } = await trip();
  const plan = await inZone.create('tupa.note', { title: 'Plan', content: 'first secret' });
  await inZone.update(plan.id, { content: 'for everyone' });
  const gone = await inZone.create('tupa.note', { title: 'Surprise', content: 'second secret' });
  await inZone.delete(gone.id);
  await new Promise((done) => setTimeout(done, 5));

  const { client: lin } = await guest('lin', secret(await link()));
  const there = within(lin, zone);
  const answers: string[] = [];
  const send = async (method: string, path: string, body?: object) => {
    const response = await app.request('/v1/' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + lin.credentials.accessToken,
        'X-Zone-Id': zone,
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    answers.push(await response.text());
    return response.status;
  };
  // One change at a time, so that a page never ends on something left out.
  let cursor = 0;
  const seen = [];
  for (;;) {
    const page = await there.pull(cursor, 1);
    seen.push(...page.items.map(({ record }) => record));
    cursor = page.cursor;
    if (!page.hasMore) break;
  }
  expect(cursor).toBe((await inZone.pull()).cursor);
  expect(seen.filter(({ id }) => id === plan.id)).toMatchObject([
    { payload: { content: 'for everyone' } },
  ]);
  expect(seen.filter(({ id }) => id === gone.id)).toMatchObject([{ deleted: true, payload: {} }]);
  answers.push(JSON.stringify(seen));

  expect(await send('GET', 'sync')).toBe(200);
  expect(await send('GET', 'records?deleted=1')).toBe(403);
  expect(await send('GET', 'search?deleted=1&q=secret')).toBe(403);
  expect(await send('GET', 'records/' + gone.id)).toBe(200);
  expect(await send('PATCH', 'records/' + gone.id, { patch: { title: 'Mine' } })).toBe(200);
  expect(await send('DELETE', 'records/' + gone.id)).toBe(200);
  const change = { id: gone.id, op: id(), patch: {}, deleted: false };
  expect(await send('POST', 'sync', { operations: [change] })).toBe(200);
  expect(await inZone.get(gone.id)).toMatchObject({
    deleted: true,
    payload: { title: 'Surprise', content: 'second secret' },
  });
  expect(answers.join()).not.toContain('secret');

  // What is deleted while someone is there can still be undone by them, with its content.
  const own = await there.create('tupa.note', { title: 'Pack', content: 'socks' });
  await inZone.delete(own.id);
  const { items } = await there.pull(cursor);
  expect(items.at(-1)!.record).toMatchObject({ deleted: true, payload: { content: 'socks' } });
  const undo = { id: own.id, op: id(), patch: {}, deleted: false };
  expect(await send('POST', 'sync', { operations: [undo] })).toBe(200);
  expect(await inZone.get(own.id)).toMatchObject({ deleted: false, payload: { title: 'Pack' } });
});

it('never shows or changes anything outside the zone, whatever route a member tries', async () => {
  const { app, within, owner, platform, zone, header, link, secret, guest } = await trip();
  const { db } = platform;
  const personal = (await owner.account()).zoneId;
  const closed = (await owner.createZone('canary zone')).id;
  const kept = await within(owner, closed).create('tupa.trip', { title: 'canary trip' });
  await owner.create('tupa.note', { title: 'canary note', content: 'canary' });
  const file = new TextEncoder().encode('canary file').buffer;
  const hash = await digest(file);
  await within(owner, closed).upload(hash, file);
  const ownerId = (await owner.account()).id;

  const { client: lin, id: linId } = await guest('lin', secret(await link()));
  const made = await app.request('/v1/me/tokens', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + lin.credentials.accessToken },
    body: JSON.stringify({ scope: 'write' }),
  });
  const { token } = (await made.json()) as { token: string };
  const state = async () =>
    JSON.stringify([
      await db.all(
        'SELECT * FROM records WHERE zone<>? AND zone IN (SELECT z.id FROM zones z JOIN spaces s ON s.id=z.space WHERE s.owner=?) ORDER BY zone,id',
        zone,
        ownerId,
      ),
      await db.all('SELECT zone,hash FROM blobs'),
      await db.all('SELECT id,email,pass,name,admin,quota,deleting,require_key FROM users'),
      await db.all('SELECT * FROM zone_members'),
      await db.all('SELECT id,role FROM zone_invites'),
      await db.all('SELECT token FROM sessions WHERE user=?', ownerId),
      await db.all('SELECT id,name FROM zones WHERE id IN (?,?,?)', zone, closed, personal),
    ]);
  const before = await state();

  const routes = new Set(
    app.routes
      .filter(({ method, path }) => method !== 'ALL' && !path.includes('*'))
      .map(({ method, path }) => `${method} ${path}`),
  );
  expect(routes.size).toBeGreaterThan(100);
  let sent = 0;
  for (const route of routes) {
    const [method, path] = route.split(' ') as [string, string];
    // These end the member's own account or sign-in, which is theirs to do.
    if (/^(DELETE \/v1\/me|POST \/v1\/auth\/logout)$/.test(route)) continue;
    // Watching waits for changes that never come here.
    if (path.endsWith('/watch')) continue;
    const targets = path.includes(':') ? [kept.id, closed, ownerId, hash] : [''];
    for (const target of targets) {
      const url = path
        .replace(/:(id|zone)\b/, path.startsWith('/v1/zones/') ? closed : target)
        .replace(/:[a-zA-Z]+/g, target);
      for (const at of [undefined, zone, closed, personal])
        for (const bearer of [lin.credentials.accessToken, token]) {
          const response = await app.request(url, {
            method,
            headers: {
              Authorization: 'Bearer ' + bearer,
              'Content-Type': 'application/json',
              ...(at ? { 'X-Zone-Id': at } : {}),
            },
            ...(method === 'GET'
              ? {}
              : {
                  body: JSON.stringify({ id: kept.id, zoneId: closed, patch: { title: 'taken' } }),
                }),
          });
          sent++;
          const text = await response.text();
          expect([route, at, text.includes('canary')]).toEqual([route, at, false]);
          expect([route, response.status === 500]).toEqual([route, false]);
        }
    }
  }
  expect(sent).toBeGreaterThan(1000);
  expect(await state()).toBe(before);
  expect((await owner.members(zone)).items.map(({ id }) => id)).toEqual([ownerId, linId]);
  expect(await within(owner, zone).get(header.id)).toMatchObject({ payload: { title: 'Kyoto' } });
}, 60_000);

it('checks the editing membership at file commit and discards an interrupted upload', async () => {
  const { within, owner, platform, zone, inZone, link, secret, guest } = await trip();
  const lin = await guest('lin', secret(await link()));
  const there = within(lin.client, zone);
  const data = new TextEncoder().encode('travel photo').buffer;
  const hash = await digest(data);
  const put = platform.storage.put.bind(platform.storage);
  platform.storage.put = async (key, bytes) => {
    await put(key, bytes);
    await owner.setRole(zone, lin.id, 'view');
  };
  await expect(there.upload(hash, data)).rejects.toMatchObject({ status: 403 });
  await expect(inZone.download(hash)).rejects.toMatchObject({ status: 404 });
  expect(await platform.db.all('SELECT key FROM asset_objects WHERE zone=?', zone)).toEqual([]);
});

it('does not release a file to an old membership when the person rejoins during a read', async () => {
  const { within, owner, platform, zone, inZone, link, secret, guest } = await trip();
  const lin = await guest('lin', secret(await link()));
  const there = within(lin.client, zone);
  const data = new TextEncoder().encode('a shared document').buffer;
  const hash = await digest(data);
  await inZone.upload(hash, data);
  const get = platform.storage.get.bind(platform.storage);
  platform.storage.get = async (key) => {
    platform.storage.get = get;
    const body = await get(key);
    await owner.removeMember(zone, lin.id);
    await lin.client.join(secret(await link()));
    return body;
  };
  await expect(there.download(hash)).rejects.toMatchObject({ status: 404 });
  expect(await there.download(hash)).toEqual(data);
});

it('never labels a joined record as owned when the person leaves during a directory read', async () => {
  const {
    platform: { db },
    zone,
    link,
    secret,
    guest,
  } = await trip();
  const lin = await guest('lin', secret(await link()));
  const all = db.all.bind(db);
  let left = false;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (!left && sql.includes('FROM records r')) {
      left = true;
      await lin.client.removeMember(zone, lin.id);
    }
    return rows;
  };
  const page = await lin.client.ownedRecords('tupa.trip', { shared: true });
  expect(left).toBe(true);
  for (const item of page.items)
    expect(page.zones?.[item.zoneId]).toEqual({ role: 'edit', owner: { name: 'owner' } });
  expect((await lin.client.ownedRecords('tupa.trip', { shared: true })).items).toEqual([]);
});

it('checks the record and available slots when publishing an invitation', async () => {
  const {
    platform: { db },
    owner,
    zone,
    header,
    link,
    inZone,
  } = await trip();
  const run = db.run.bind(db);
  const duringInsert = (other: () => Promise<unknown>) => {
    db.run = async (sql, ...args) => {
      if (sql.includes('INSERT INTO zone_invites')) {
        db.run = run;
        await other();
      }
      return run(sql, ...args);
    };
  };
  for (let i = 0; i < 19; i++) await link();
  duringInsert(link);
  expect(await failure(link())).toBe('409 too_many_invites');
  expect((await owner.invites(zone)).items).toHaveLength(20);
  await db.run('DELETE FROM zone_invites WHERE zone=?', zone);
  duringInsert(() => inZone.delete(header.id));
  expect(await failure(link())).toBe('404 record_not_found');
  expect((await owner.invites(zone)).items).toEqual([]);
});

it('uses the server order of membership and deletion even with a fast or slow device', async () => {
  const { within, zone, inZone, link, secret, guest } = await trip();
  const erase = (key: string, offset: number) =>
    inZone.push([
      {
        op: id(),
        id: key,
        patch: {},
        deleted: true,
        clock: `${Date.now() + offset}-000000-${id()}`,
      },
    ]);
  const early = await inZone.create('tupa.note', { title: 'Before', content: 'private' });
  const late = await inZone.create('tupa.note', { title: 'After', content: 'shared' });
  await erase(early.id, 60_000);
  const lin = await guest('lin', secret(await link()));
  const there = within(lin.client, zone);
  await erase(late.id, -60_000);
  // Touching a field while deleted does not make that earlier deletion visible.
  await inZone.update(early.id, { title: 'Updated' });
  expect((await there.get(early.id)).payload).toEqual({});
  expect((await there.get(late.id)).payload).toEqual(late.payload);
  const { items } = await there.pull();
  const seen = (key: string) => items.find(({ record }) => record.id === key)?.record.payload;
  expect(seen(early.id)).toEqual({});
  expect(seen(late.id)).toEqual(late.payload);
  await inZone.push([{ op: id(), id: early.id, patch: {}, deleted: false }]);
  await inZone.delete(early.id);
  expect((await there.get(early.id)).payload).toMatchObject({ content: 'private' });
});
