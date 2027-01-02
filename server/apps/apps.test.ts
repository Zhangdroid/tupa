import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqliteDatabase } from '../storage/local';
import { id, type Arg } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { capabilityTask } from '../ai/capabilities';

// Two invented apps. Nothing in the server mentions either of them.
const practice = 'example.piano.practice';
const workout = 'example.fitness.workout';
const piano = {
  version: 2 as const,
  appId: 'example.piano',
  types: {
    [practice]: {
      title: 'piece',
      start: 'playedAt',
      timeZone: 'zone',
      shares: ['piece', 'minutes'],
      suggests: ['minutes', 'notes'],
    },
  },
  access: [{ type: 'tupa.task', mode: 'write' as const }],
};
const fitness = {
  version: 2 as const,
  appId: 'example.fitness',
  types: { [workout]: { title: 'name', start: 'at', shares: ['name'] } },
  access: [{ type: practice, fields: ['piece', 'minutes'] }],
};
const session = {
  piece: 'Clair de Lune',
  playedAt: '2026-03-04T02:30:00Z',
  zone: 'America/Los_Angeles',
  minutes: 40,
  notes: 'Private teacher remark',
};
const status = (code: number) => expect.objectContaining({ status: code });

async function installed() {
  const base = await fixture();
  const { client, transport } = base;
  await client.installApp(piano);
  await client.installApp(fitness);
  const { zoneId } = await client.account();
  const connect = async (
    appId: string,
    access: Parameters<typeof client.createAppCredential>[1]['access'] = [],
  ) => {
    const issued = await client.createAppCredential(appId, { zoneId, access });
    return {
      issued,
      app: new TupaClient('https://example.test', { accessToken: issued.token }, transport),
    };
  };
  return { ...base, zoneId, connect };
}

it('limits an app to its own record types on every route', async () => {
  const { client, app: server, connect } = await installed();
  const note = await client.create('tupa.note', { title: 'Diary', content: 'Secret' });
  const { app, issued } = await connect('example.piano');
  const mine = await app.create(practice, session);
  await app.update(mine.id, { minutes: 45 });

  expect((await app.get(mine.id)).payload.minutes).toBe(45);
  expect((await app.history(mine.id)).items).toHaveLength(2);
  expect((await app.timeline()).items.map((r) => r.id)).toEqual([mine.id]);
  expect((await app.search({ q: 'secret' })).items).toEqual([]);
  expect((await app.search({ type: 'tupa.note' })).items).toEqual([]);
  expect((await app.pull()).items.every((i) => i.record.type === practice)).toBe(true);
  expect((await app.pull()).items).toHaveLength(2);

  // A hidden record behaves exactly like a missing one.
  for (const key of [note.id, id()]) {
    await expect(app.get(key)).rejects.toEqual(status(404));
    await expect(app.history(key)).rejects.toEqual(status(404));
    await expect(app.restore(key, 1)).rejects.toMatchObject({ message: 'record_not_found' });
    await expect(app.update(key, { title: 'x' })).rejects.toEqual(status(404));
    await expect(app.delete(key)).rejects.toEqual(status(404));
  }
  await expect(app.create('tupa.note', { title: 'x', content: '' })).rejects.toEqual(status(403));
  await expect(app.create(workout, { name: 'Run' })).rejects.toEqual(status(403));
  const op = { op: id(), id: note.id, type: 'tupa.note', patch: { title: 'x' } };
  await expect(app.push([op])).rejects.toEqual(status(403));
  // Another type's operation ID must not replay that record to this app.
  const reused = id();
  await client.push([{ ...op, op: reused }]);
  await expect(app.push([{ ...op, op: reused }])).rejects.toEqual(status(409));
  expect((await client.get(note.id)).payload.title).toBe('x');

  for (const [method, path] of [
    ['GET', '/v1/me'],
    ['GET', '/v1/me/apps'],
    ['GET', '/v1/zones'],
    ['GET', '/v1/storage'],
    ['GET', '/v1/schemas'],
    ['GET', '/v1/records/' + mine.id + '/related'],
    ['GET', '/v1/records/connector-target'],
    ['GET', '/v1/entities/' + note.id + '/graph'],
    ['GET', '/v1/timeline/history'],
    ['GET', '/v1/memory/status'],
    ['GET', '/v1/memory/evidence'],
    ['GET', '/v1/assets'],
    ['GET', '/v1/assets/' + 'a'.repeat(64)],
    ['PUT', '/v1/assets/' + 'a'.repeat(64)],
    ['POST', '/v1/memory/search'],
    ['POST', '/v1/timeline/history'],
    ['POST', '/v1/import'],
    ['POST', '/v1/restore'],
    ['POST', '/v1/ai/invoke'],
    ['POST', '/mcp'],
  ] as const) {
    const response = await server.request(path, {
      method,
      headers: { Authorization: 'Bearer ' + issued.token, 'Content-Type': 'application/json' },
      ...(method === 'GET' ? {} : { body: '{}' }),
    });
    expect([401, 403], method + ' ' + path).toContain(response.status);
  }
});

it('shares approved fields of live and future records, bounded by both apps', async () => {
  const { client, connect } = await installed();
  const { app: player } = await connect('example.piano');
  const { app } = await connect('example.fitness', [{ type: practice, fields: ['minutes'] }]);
  const first = await player.create(practice, session);
  const page = () => app.sharedRecords(practice);
  expect((await page()).items).toEqual([
    { id: first.id, createdAt: first.createdAt, values: { minutes: 40 } },
  ]);
  const second = await player.create(practice, { piece: 'Gymnopédie' });
  expect((await page()).items[1]).toMatchObject({ id: second.id, values: {} });
  const start = await app.sharedRecords(practice, { limit: 1 });
  expect(start.next).toBe(first.id);
  expect((await app.sharedRecords(practice, { after: start.next! })).items).toHaveLength(1);
  await expect(app.get(first.id)).rejects.toEqual(status(404));
  await player.delete(first.id);
  expect((await page()).items.map((r) => r.id)).toEqual([second.id]);
  expect((await client.accessAudit()).items[0]).toMatchObject({
    recipient: 'app',
    appId: 'example.fitness',
    purpose: 'shared',
    result: 'ok',
  });

  // The publisher withdraws a field. Issued credentials lose it at once.
  await client.installApp({
    ...piano,
    types: { [practice]: { ...piano.types[practice], shares: ['piece'] } },
  });
  await expect(page()).rejects.toMatchObject({ message: 'type_not_shared' });
  const { app: plain } = await connect('example.fitness');
  await expect(plain.sharedRecords(practice)).rejects.toMatchObject({ message: 'type_forbidden' });
});

it('issues only declared access and never widens an existing credential', async () => {
  const { client, connect } = await installed();
  for (const access of [
    [{ type: 'tupa.note', mode: 'read' as const }],
    [{ type: 'tupa.task', fields: ['title'] }],
  ])
    await expect(connect('example.piano', access)).rejects.toMatchObject({
      message: 'access_not_declared',
    });
  const { app, issued } = await connect('example.piano', [{ type: 'tupa.task', mode: 'read' }]);
  const task = await client.create('tupa.task', { title: 'Tune piano' });
  expect((await app.get(task.id)).payload.title).toBe('Tune piano');
  await expect(app.update(task.id, { done: true })).rejects.toMatchObject({
    message: 'type_forbidden',
  });
  await client.installApp({
    ...piano,
    access: [...piano.access, { type: 'tupa.note', mode: 'write' }],
  });
  await expect(app.create('tupa.note', { title: 'x', content: '' })).rejects.toEqual(status(403));

  const listed = (await client.authorizations()).apps.find((a) => a.appId === 'example.piano');
  expect(listed?.grants[0]).toMatchObject({ kind: 'app', id: issued.id, types: [practice] });
  expect((await client.authorizationImpact('example.piano')).credentials.app).toBe(1);
  await client.revokeApplication('example.piano');
  await expect(app.pull()).rejects.toEqual(status(401));

  const again = await connect('example.piano');
  const kept = await again.app.create(practice, session);
  await client.uninstallApp('example.piano');
  await expect(again.app.pull()).rejects.toEqual(status(401));
  expect((await client.get(kept.id)).payload).toEqual(session);
  expect((await client.apps()).items.map((a) => a.manifest.appId)).toEqual(['example.fitness']);
});

it('rejects declarations that claim another namespace or a protected type', async () => {
  const { client } = await installed();
  const install = (change: object) => client.installApp({ ...piano, ...change } as typeof piano);
  for (const change of [
    { version: 1 },
    { types: { 'example.other.thing': {} } },
    { types: { [practice]: { start: '$.payload.x' } } },
    { types: {}, access: [] },
    { access: [{ type: 'tupa.purchase', mode: 'read' }] },
    { access: [{ type: 'tupa.relation', mode: 'write' }] },
    { access: [{ type: workout, mode: 'read' }] },
    { appId: 'tupa.piano', types: {} },
    { entrypoint: 'https://example.test/run.js' },
  ])
    await expect(install(change), JSON.stringify(change)).rejects.toEqual(status(400));
  const nested = { ...piano, appId: 'example.piano.practice', types: {} };
  await expect(client.installApp(nested)).rejects.toMatchObject({
    message: 'app_namespace_conflict',
  });
});

it('answers a dated question from the field a declaration names', async () => {
  const base = await fixture();
  const { client } = base;
  const record = await client.create(practice, session);
  const ask = async () => {
    while ((await client.memoryStatus()).pending) await client.processMemory(10);
    return client.searchMemory({
      q: 'Clair de Lune',
      day: '2026-03-03',
      timeZone: 'America/Los_Angeles',
    });
  };
  expect((await ask()).answer?.state).toBe('no_confirmed_match');
  // Installing afterwards rebuilds what was already stored.
  await client.installApp(piano);
  const found = await ask();
  expect(found.answer).toMatchObject({
    state: 'match',
    recordId: record.id,
    localTime: '18:30',
  });
  expect(found.items[0]?.title).toBe('Clair de Lune');
  await client.create(practice, { ...session, playedAt: '2026-03-04T06:30:00Z' });
  expect((await ask()).answer?.state).toBe('ambiguous');
  const recent = await client.create(practice, { ...session, playedAt: '2031-01-01T00:00:00Z' });
  expect((await client.timeline({ type: practice })).items[0]?.id).toBe(recent.id);
  await client.uninstallApp('example.piano');
  expect((await ask()).answer?.state).toBe('no_confirmed_match');
});

it('reviews AI suggestions for the fields a declaration opens', async () => {
  const { client, transport, zoneId } = await installed();
  const record = await client.create(practice, session);
  const input = { appId: 'example.coach', zoneId, recordId: record.id };
  await expect(client.createProposalGrant({ ...input, fields: ['piece'] })).rejects.toMatchObject({
    message: 'invalid_proposal_target',
  });
  const grant = await client.createProposalGrant({ ...input, fields: ['minutes', 'notes'] });
  const agent = new TupaClient('https://example.test', { accessToken: grant.token }, transport);
  await expect(
    agent.submitProposal({ requestId: id(), patch: { piece: 'Other' } }),
  ).rejects.toMatchObject({ message: 'field_forbidden' });
  const receipt = await agent.submitProposal({ requestId: id(), patch: { minutes: 50 } });
  const detail = await client.proposal(receipt.id);
  expect(detail).toMatchObject({ before: { minutes: 40 }, patch: { minutes: 50 } });
  const approved = await client.approveProposal(receipt.id, detail.expectedOp);
  expect((await client.get(record.id)).payload.minutes).toBe(50);
  await client.undoProposal(receipt.id, approved.appliedOp!);
  expect((await client.get(record.id)).payload).toEqual(session);
  await client.delete(record.id);
  expect((await client.proposal(receipt.id)).redacted).toBe(true);
});

it('wakes an app only for types it can read and supports its offline replica', async () => {
  const { client, connect, zoneId } = await installed();
  const { app } = await connect('example.piano');
  const { accountId } = await app.appIdentity();
  const waiting = app.watchSync(0, 400);
  await client.create('tupa.note', { title: 'Diary', content: 'Secret' });
  expect(await waiting).toEqual({ changed: false });
  const woken = app.watchSync(0, 5000);
  await client.create('tupa.note', { title: 'Diary', content: 'Secret' });
  const record = await client.create(practice, session);
  expect(await woken).toEqual({ changed: true });

  const scope = { origin: 'https://example.test', accountId, zoneId };
  const db = new DatabaseSync(':memory:');
  const replica = new OfflineReplica(sqliteDriver(db), scope, app.syncProvider(scope));
  await replica.sync();
  expect(replica.get(record.id)?.payload.piece).toBe('Clair de Lune');
  replica.update(record.id, { minutes: 60 });
  await replica.sync();
  expect((await client.get(record.id)).payload.minutes).toBe(60);
  db.close();
});

it('upgrades existing audit rows, proposals and credentials unchanged', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-upgrade-apps-'));
  const full = fileURLToPath(new URL('../storage/migrations', import.meta.url));
  const legacy = join(root, 'legacy');
  mkdirSync(legacy);
  for (const file of readdirSync(full).filter((name) => name.endsWith('.sql') && name < '0022'))
    copyFileSync(join(full, file), join(legacy, file));
  const snapshot = async ({ db }: ReturnType<typeof sqliteDatabase>) => ({
    audit: await db.all('SELECT * FROM audit'),
    access: await db.all('SELECT * FROM access_audit'),
    proposals: await db.all('SELECT * FROM proposals ORDER BY id'),
    sessions: await db.all('SELECT token,scope,proposal,app_grant FROM sessions'),
    changes: await db.all('SELECT * FROM changes'),
  });
  let store = sqliteDatabase(root, legacy);
  try {
    await store.db.batch([
      [
        "INSERT INTO users(id,email,pass,name,quota,created) VALUES('u','a@example.test','x','A',1,1)",
      ],
      ["INSERT INTO spaces(id,owner) VALUES('s','u')"],
      ["INSERT INTO zones(id,space,name) VALUES('z','s','Personal')"],
      [
        `INSERT INTO records(zone,id,type,doc,op,stamp,occurred,deleted,search)
         VALUES('z','r','tupa.note','{"type":"tupa.note","payload":{}}','o','1','1',0,'')`,
      ],
      [
        `INSERT INTO sessions(token,user,device,expires,until_ms,scope,zone,created,proposal)
         VALUES('t','u','g',1,1,'proposal','z',1,'{"recordId":"r"}')`,
      ],
      ["INSERT INTO access_audit VALUES('u',1,1,'mcp','read',NULL,'g','search','ok')"],
      ...['pending', 'approved'].map((state): [string, string, string, string] => [
        `INSERT INTO proposals(id,owner,grant_id,request_id,app,zone,record,type,fields,patch,expected_op,state,created)
         VALUES(?,'u','g',?,'example.a','z','r','tupa.note','["title"]','{"title":"x"}','o',?,1)`,
        state,
        state,
        state,
      ]),
    ]);
    const before = await snapshot(store);
    store.close?.();
    store = sqliteDatabase(root, full);
    expect(await snapshot(store)).toEqual(before);
    expect(await store.db.all('PRAGMA foreign_key_check')).toEqual([]);
    await store.db.run("UPDATE records SET deleted=1,op='o2' WHERE id='r'");
    expect(await store.db.all('SELECT DISTINCT patch FROM proposals')).toEqual([{ patch: null }]);
  } finally {
    store.close?.();
    rmSync(root, { recursive: true, force: true });
  }
});

it('keeps invalid offline creations reviewable and syncs the corrected payload after restart', async () => {
  const { client, connect, zoneId } = await installed();
  const { app } = await connect(piano.appId);
  const { accountId } = await app.appIdentity();
  const db = new DatabaseSync(':memory:');
  try {
    const scope = { origin: 'https://example.test', accountId, zoneId };
    const provider = app.syncProvider(scope);
    const old = new OfflineReplica(sqliteDriver(db), scope, provider);
    const row = old.create(practice, { piece: 'Nocturne', minutes: 'forty' });
    const types = {
      [practice]: {
        ...piano.types[practice],
        fields: {
          piece: { type: 'text' as const, required: true },
          minutes: { type: 'integer' as const },
        },
      },
    };
    await client.installApp({ ...piano, types });
    await expect(old.sync()).rejects.toMatchObject({ status: 422, message: 'invalid_app_fields' });
    const fresh = new OfflineReplica(sqliteDriver(db), scope, provider, types);
    expect(fresh.pending()).toHaveLength(1);
    expect(fresh.get(row.id)?.payload.minutes).toBe('forty');
    expect(() => fresh.create(practice, { minutes: 30 })).toThrow('invalid_app_fields');
    expect(() => fresh.previewCorrection(row.id, { piece: 'Nocturne', minutes: 1.5 })).toThrow(
      'invalid_app_fields',
    );
    const plan = fresh.previewCorrection(row.id, { piece: 'Nocturne', minutes: 40 });
    fresh.correctRejected(plan, { confirm: true, op: plan.op });
    await fresh.sync();
    expect((await app.get(row.id)).payload.minutes).toBe(40);
    expect(fresh.pending()).toEqual([]);
    expect(fresh.correctedEdits(row.id)[0]?.original.patch.minutes).toBe('forty');
  } finally {
    db.close();
  }
});

it('retries a write under the current declaration when validation races an install', async () => {
  const { client, platform } = await installed();
  const run = platform.db.run.bind(platform.db);
  let changed = false;
  platform.db.run = async (sql, ...params) => {
    if (!changed && sql.includes('INSERT INTO records(')) {
      changed = true;
      await client.installApp({
        ...piano,
        types: { [practice]: { fields: { minutes: { type: 'integer' } } } },
      });
    }
    return run(sql, ...params);
  };
  await expect(client.create(practice, { minutes: 'forty' })).rejects.toMatchObject({
    status: 422,
    message: 'invalid_app_fields',
  });
  expect((await client.pull()).items).toEqual([]);
});

it.each(['sync', 'records', 'record', 'history', 'search', 'timeline'])(
  'withholds %s results when an app is revoked during the read',
  async (route) => {
    const {
      client,
      platform: { db },
      connect,
      app: server,
    } = await installed();
    const { issued } = await connect('example.piano');
    const record = await client.create(practice, session);
    const path =
      route === 'record'
        ? 'records/' + record.id
        : route === 'history'
          ? 'records/' + record.id + '/history'
          : route;
    const all = db.all.bind(db);
    let revoked = false;
    db.all = async <T>(sql: string, ...args: Arg[]) => {
      const rows = await all<T>(sql, ...args);
      if (!revoked && JSON.stringify(rows).includes(session.piece)) {
        revoked = true;
        await client.revokeApplication('example.piano');
      }
      return rows;
    };
    const result = await server.request('/v1/' + path, {
      headers: { Authorization: 'Bearer ' + issued.token },
    });
    expect(revoked).toBe(true);
    expect(result.status).toBe(401);
    expect(await result.text()).not.toContain(session.piece);
  },
);

it('checks app watch visibility without loading documents or renewing an elapsed wait', async () => {
  const {
    client,
    connect,
    platform: { db },
  } = await installed();
  const { app } = await connect('example.piano');
  await client.create('tupa.note', { title: 'Diary', content: 'Other type' });
  const all = db.all.bind(db);
  let queries = 0;
  let loaded = 0;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.includes('FROM changes')) {
      queries++;
      loaded += rows.filter((row) => Object.hasOwn(row as object, 'doc')).length;
    }
    return rows;
  };
  expect(await app.watchSync(0, 0)).toEqual({ changed: false });
  const hiddenQueries = queries;
  await client.create(practice, session);
  queries = 0;
  loaded = 0;
  expect(await app.watchSync(0, 0)).toEqual({ changed: true });
  expect({ hiddenQueries, queries, loaded }).toEqual({ hiddenQueries: 1, queries: 1, loaded: 0 });
});

it('shares the background allowance across installed apps without sharing search results', async () => {
  let calls = 0;
  const { client, transport } = await fixture(
    {
      version: 1,
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [
            capabilityTask('embed', async () => {
              calls++;
              return { vector: [1, 2] };
            }),
          ],
        },
      ],
      profiles: [{ version: 1, id: 'local', protocol: 'fixture', model: 'text', tasks: ['embed'] }],
    },
    { TUPA_MEMORY_MODELS: 'auto', TUPA_MEMORY_POLICY: JSON.stringify({ budget: { maxCalls: 1 } }) },
  );
  const { zoneId } = await client.account();
  const open = async (manifest: typeof piano | typeof fitness) => {
    await client.installApp(manifest);
    const grant = await client.createAppCredential(manifest.appId, {
      zoneId,
      access: [],
      allowMemory: true,
    });
    return new TupaClient('https://example.test', { accessToken: grant.token }, transport);
  };
  const first = await open(piano);
  const second = await open(fitness);
  const a = await first.create(practice, { piece: 'orchid concerto' });
  const b = await second.create(workout, { name: 'orchid hike' });
  await client.processMemory(10);
  for (const [app, id] of [
    [first, a.id],
    [second, b.id],
  ] as const) {
    expect((await app.searchMemory({ q: 'orchid' })).items.map((item) => item.recordId)).toEqual([
      id,
    ]);
    await expect(app.backgroundUsage()).rejects.toEqual(status(403));
  }
  expect((await client.backgroundUsage()).calls).toBe(1);
  expect(calls).toBe(1);
  await client.revokeApplication(fitness.appId);
  await expect(second.searchMemory({ q: 'orchid' })).rejects.toEqual(status(401));
  expect((await first.searchMemory({ q: 'orchid' })).items.map((item) => item.recordId)).toEqual([
    a.id,
  ]);
});
