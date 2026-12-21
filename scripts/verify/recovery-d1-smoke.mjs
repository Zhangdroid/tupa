import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { getPlatformProxy } from 'wrangler';
import { d1Reader, snapshotD1 } from '../ops/recovery-d1.mjs';
import { restore } from '../ops/recovery-core.mjs';

export async function exerciseD1({ url, key, config, temp, pepper, port, start, stop }) {
  let token;
  let origin = url;
  async function call(path, method = 'GET', body) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body && !Buffer.isBuffer(body)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch(origin + '/v1/' + path, { method, headers, body });
    if (!response.ok) throw Error(method + ' ' + path + ' ' + response.status);
    return response.headers.get('content-type')?.includes('json')
      ? response.json()
      : Buffer.from(await response.arrayBuffer());
  }
  const login = { email: 'recovery@example.test', password: randomBytes(20).toString('hex') };
  token = (await call('auth/register', 'POST', { ...login, bootstrap: key })).accessToken;
  const bytes = randomBytes(1024);
  const hash = createHash('sha256').update(bytes).digest('hex');
  await call('assets/' + hash, 'PUT', bytes);
  const record = await call('records', 'POST', {
    type: 'tupa.file',
    payload: { title: 'Before', assetId: hash },
  });
  const path = 'records/' + record.id;
  await call(path, 'PATCH', { patch: { title: 'After' } });
  const history = await call(path + '/history');
  const owner = token;
  const grant = await call('me/app-grants', 'POST', {
    appId: 'example.restore',
    zoneId: record.zoneId,
    policy: { kind: 'book.title', recordTypes: ['tupa.book'] },
  });
  token = grant.token;
  await call('memory/evidence');
  token = owner;
  const { zoneId } = record;
  const note = await call('records', 'POST', {
    type: 'tupa.note',
    payload: { title: 'Test', content: 'Original' },
  });
  const agent = await call('me/proposal-grants', 'POST', {
    zoneId,
    appId: 'example.restore',
    recordId: note.id,
    fields: ['content'],
  });
  token = agent.token;
  const receipt = await call('ai/proposals', 'POST', {
    requestId: '01905000-0000-7000-8000-000000000001',
    patch: { content: 'Proposed' },
  });
  token = owner;
  const review = 'me/proposals/' + receipt.id;
  const pending = await call(review);
  assert.equal(pending.state, 'pending');
  const person = await call('records', 'POST', {
    type: 'tupa.participant',
    payload: { name: 'Author' },
  });
  const binding = await call('me/bindings', 'POST', { zoneId, participantId: person.id });
  const purpose = 'books.highlights.v1';
  await call('me/projection-policy', 'POST', { zoneId, purpose, enabled: true });
  const reader = await call('me/projection-grants', 'POST', {
    bindingId: binding.id,
    purpose,
    appId: 'example.restore',
  });
  const book = await call('records', 'POST', { type: 'tupa.book', payload: { title: 'Original' } });
  await call('records', 'POST', {
    type: 'tupa.highlight',
    payload: {
      highlight: {
        participantId: person.id,
        bookId: book.id,
        selected: true,
        excerpt: 'First line',
      },
    },
  });
  const grants = await call('me/authorizations');
  token = reader.token;
  const delta = () => call('projections/delta', 'POST', { scope: reader.scope });
  const before = await delta();
  assert.equal(before.items[0].book, 'Original');
  token = owner;
  const historyOfAccess = await call('me/access-audit');
  assert.ok(historyOfAccess.items.some((item) => item.grantId === grant.id));
  await stop();
  const archive = join(temp, 'archive');
  const platform = await getPlatformProxy({
    configPath: config,
    envFiles: [],
    remoteBindings: false,
    persist: { path: join(temp, 'cf', 'v3') },
  });
  try {
    const read = d1Reader(
      '00000000-0000-0000-0000-000000000001',
      {
        TUPA_D1_STOPPED: '1',
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
        CLOUDFLARE_API_TOKEN: 'fixture',
      },
      async (endpoint, options) => {
        assert.equal(new URL(endpoint).origin, 'https://api.cloudflare.com');
        assert.equal(options.redirect, 'error');
        const { sql } = JSON.parse(options.body);
        assert.match(sql, /^SELECT /);
        const result = await platform.env.DB.prepare(sql).all();
        return Response.json({ success: true, result: [result] });
      },
    );
    const objects = {
      get: async (key) => (await platform.env.ASSETS.get(key))?.arrayBuffer() ?? null,
    };
    await snapshotD1(read, objects, archive);
    await assert.rejects(
      snapshotD1(async () => [], objects, join(temp, 'invalid')),
      /incompatible_migrations/,
    );
    let scans = 0;
    await assert.rejects(
      snapshotD1(
        async (sql) => {
          const rows = await read(sql);
          if (sql.includes('rowid AS _position,* FROM "users"') && ++scans === 2)
            rows[0].name = 'concurrent change';
          return rows;
        },
        objects,
        join(temp, 'changed'),
      ),
      /source_changed/,
    );
  } finally {
    await platform.dispose();
  }
  const target = join(temp, 'recovered');
  await restore(archive, target);
  const number = await port();
  origin = await start(
    process.execPath,
    ['dist/server.mjs'],
    { TUPA_DATA: target, TUPA_PEPPER: pepper, TUPA_HOST: '127.0.0.1', PORT: String(number) },
    number,
  );
  token = undefined;
  token = (await call('auth/login', 'POST', login)).accessToken;
  assert.ok(token);
  assert.deepEqual(await call('me/access-audit'), historyOfAccess);
  assert.deepEqual(await call('me/authorizations'), grants);
  assert.deepEqual(await call(review), pending);
  const session = token;
  token = reader.token;
  assert.deepEqual(await delta(), before);
  token = session;
  await call('records/' + book.id, 'PATCH', { patch: { title: 'Restored title' } });
  token = reader.token;
  const after = await delta();
  assert.equal(after.items[0].book, 'Restored title');
  assert.equal(after.items[0].key, before.items[0].key);
  assert.notEqual(after.snapshot, before.snapshot);
  token = session;
  await call(review + '/approve', 'POST', { expectedOp: pending.expectedOp });
  assert.equal((await call('records/' + note.id)).payload.content, 'Proposed');
  assert.equal((await call(path)).payload.title, 'After');
  assert.deepEqual(await call(path + '/history'), history);
  assert.deepEqual(await call('assets/' + hash), bytes);
  await call(path, 'PATCH', { patch: { title: 'Recovered' } });
  assert.equal((await call(path + '/history')).items.length, history.items.length + 1);
  console.log(
    'D1 and R2 recovery verified with a fresh login, original history, file bytes and a new edit.',
  );
}
