import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportArchive, importArchive, verifyArchive } from '../ops/archive.mjs';
const origin = process.env.TUPA_URL || 'http://127.0.0.1:8787';
if (
  !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname) &&
  !process.env.TUPA_BOOTSTRAP
)
  throw Error('Provide a dedicated remote test bootstrap');
const bootstrap =
  process.env.TUPA_BOOTSTRAP ||
  (await readFile(join(process.env.TUPA_DATA || '.tupa-cloud', 'bootstrap'), 'utf8')).trim();
const local = process.env.TUPA_RESTORE_URL;
if (process.env.TUPA_DISPOSABLE !== '1')
  throw Error(
    'This test permanently consumes setup. Use TUPA_DISPOSABLE=1 on an isolated installation.',
  );
const tmp = await mkdtemp(join(tmpdir(), 'tupa-smoke-'));
const suffix = () => randomBytes(16).toString('hex');
function checkOrigin(url) {
  const u = new URL(url);
  assert.ok(u.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(u.hostname));
}
async function account(url, key, inviter) {
  checkOrigin(url);
  const email = 'tupa-lab-' + suffix() + '@example.com';
  const password = 'Tupa!' + suffix();
  let token;
  const request = async (path, method = 'GET', body, status, zoneId) => {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    if (zoneId) headers['X-Zone-Id'] = zoneId;
    const init = { method, headers, redirect: 'error' };
    if (body instanceof Uint8Array) init.body = body;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(url + path, init);
    if (status ? res.status !== status : !res.ok)
      throw Error(method + ' ' + path + ' ' + res.status + ' ' + (await res.text()).slice(0, 120));
    if (status && status >= 400) return;
    if (res.headers.get('content-type')?.includes('json')) return res.json();
    return new Uint8Array(await res.arrayBuffer());
  };
  const registration = await request('/v1/auth/register', 'POST', {
    email,
    password,
    ...(inviter
      ? { invite: (await inviter.request('/v1/auth/invites', 'POST', { email })).token }
      : { bootstrap: key }),
  });
  token = registration.accessToken;
  try {
    const login = await request('/v1/auth/login', 'POST', { email, password });
    assert.ok(login.accessToken);
    token = login.accessToken;
  } catch (error) {
    await request('/v1/me', 'DELETE', { password });
    throw error;
  }
  return { url, token, password, request, close: () => request('/v1/me', 'DELETE', { password }) };
}
const accounts = [];
try {
  const a = await account(origin, bootstrap);
  accounts.push(a);
  const b = await account(origin, undefined, a);
  accounts.push(b);
  const memoryZone = await b.request('/v1/zones', 'POST', { name: 'Indexing fixture' });
  const memoryRequest = (path, method, body) =>
    b.request(path, method, body, undefined, memoryZone.id);
  const item = await memoryRequest('/v1/records', 'POST', {
    type: 'tupa.event',
    payload: { title: 'Behind the wheel drive test', start: '2026-12-21T18:30:00Z' },
  });
  await memoryRequest('/v1/memory/process', 'POST', { limit: 2 });
  const memory = await memoryRequest('/v1/memory/search', 'POST', {
    q: 'Driving test',
    day: '2026-12-21',
    timeZone: 'America/Los_Angeles',
  });
  assert.equal(memory.answer?.recordId, item.id);
  assert.equal(memory.answer?.localTime, '10:30');
  const time = memory.items[0].evidence.find((entry) => entry.ref.kind === 'event.time');
  assert.equal(time.value, '2026-12-21T18:30:00.000Z');
  const grant = await b.request('/v1/me/app-grants', 'POST', {
    appId: 'example.calendar',
    zoneId: memoryZone.id,
    sources: [time.ref],
  });
  const readAsApp = (path) =>
    fetch(origin + '/v1/' + path, {
      headers: { Authorization: 'Bearer ' + grant.token },
      redirect: 'error',
    });
  assert.deepEqual((await (await readAsApp('memory/evidence')).json()).items, [time]);
  assert.equal((await readAsApp('records/' + item.id)).status, 403);
  await memoryRequest('/v1/records/' + item.id, 'DELETE');
  assert.deepEqual((await (await readAsApp('memory/evidence')).json()).items, []);
  await b.request('/v1/me/app-grants/' + grant.id, 'DELETE');
  assert.equal((await readAsApp('memory/evidence')).status, 401);
  console.log('Time-only app grant, removal and revocation passed.');
  assert.equal(
    (await memoryRequest('/v1/memory/search', 'POST', { q: 'Driving test' })).items.length,
    0,
  );
  console.log('Memory indexing, time zones and removal passed.');
  const challenge = await a.request('/v1/auth/passkeys/login/options', 'POST', {});
  assert.equal(challenge.options.userVerification, 'required');
  const create = await a.request('/v1/auth/passkeys/register/options', 'POST', {
    password: a.password,
  });
  assert.equal(create.options.authenticatorSelection.residentKey, 'required');
  const room = await a.request('/v1/zones', 'POST', { name: 'Shared' });
  const share = await a.request('/v1/shares', 'POST', {
    zoneId: room.id,
    label: 'Visitor',
    role: 'edit',
  });
  const claim = await a.request('/v1/shares/claim', 'POST', {
    invitation: share.invitation,
    name: 'Visitor',
  });
  const visit = async (method, scope = room.id) =>
    fetch(origin + '/v1/records', {
      method,
      redirect: 'error',
      headers: {
        'X-Zone-Id': scope,
        Authorization: 'Bearer ' + claim.accessToken,
        'Content-Type': 'application/json',
      },
      ...(method === 'POST'
        ? { body: JSON.stringify({ type: 'tupa.trip', payload: { title: 'Weekend' } }) }
        : {}),
    });
  assert.equal((await visit('GET')).status, 403);
  await a.request('/v1/shares/' + share.id + '/approve', 'POST', { code: claim.code });
  assert.equal((await visit('POST')).status, 201);
  assert.equal((await visit('GET', (await a.request('/v1/me')).zoneId)).status, 403);
  await a.request('/v1/shares/' + share.id, 'DELETE');
  assert.equal((await visit('GET')).status, 403);
  console.log('Passkey options, guest isolation, editing and revocation passed.');
  const payload = {
    title: 'Tupa smoke',
    content: 'Sunset 海边日落',
    tags: ['trip'],
    location: { lat: 32.85, lng: -117.27 },
  };
  const spec = await a.request('/openapi.json');
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.paths['/v1/records'].post.requestBody);
  const note = await a.request('/v1/records', 'POST', { type: 'tupa.note', payload });
  await b.request('/v1/records/' + note.id, 'GET', undefined, 404);
  for (const term of ['sunset', '日落'])
    assert.equal(
      (await a.request('/v1/search?q=' + encodeURIComponent(term))).items[0].id,
      note.id,
    );
  assert.equal((await a.request('/v1/timeline?lat=32.85&lng=-117.27&km=2')).items.length, 1);
  console.log('Account isolation, search and timeline passed.');
  const { token: readToken } = await a.request('/v1/me/tokens', 'POST', { zoneId: note.zoneId });
  async function rpc(method, params) {
    const response = await fetch(origin + '/mcp', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + readToken,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    assert.equal(response.status, 200);
    const body = await response.text();
    const message = body.startsWith('{')
      ? body
      : body
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice(6);
    return JSON.parse(message);
  }
  const tools = (await rpc('tools/list', {})).result.tools;
  assert.equal(tools.length, 11);
  assert.ok(tools.some((t) => t.name === 'search_memory'));
  assert.ok(tools.some((t) => t.name === 'get_context'));
  assert.ok(tools.every((t) => t.annotations.readOnlyHint));
  const search = await rpc('tools/call', { name: 'search', arguments: { q: 'sunset' } });
  assert.equal(JSON.parse(search.result.content[0].text).items[0].id, note.id);
  const denied = await rpc('tools/call', {
    name: 'create_note',
    arguments: { title: 'forbidden', content: 'sample' },
  });
  assert.ok(denied.error);
  const preview = await a.request('/v1/ai/preview', 'POST', { question: 'sunset' });
  assert.equal(preview.citations[0].recordId, note.id);
  console.log('MCP read-only access, tool execution and grounded preview passed.');
  const data = randomBytes(1024),
    hash = createHash('sha256').update(data).digest('hex');
  await a.request('/v1/assets/' + hash, 'PUT', data);
  assert.deepEqual(Buffer.from(await a.request('/v1/assets/' + hash)), data);
  await b.request('/v1/assets/' + hash, 'GET', undefined, 404);
  const file = await a.request('/v1/records', 'POST', {
    type: 'tupa.file',
    payload: { title: 'smoke.bin', assetId: hash },
  });
  await a.request('/v1/records', 'POST', {
    type: 'tupa.relation',
    payload: { from: note.id, to: file.id, kind: 'attachment', origin: 'manual' },
  });
  assert.equal(
    (await a.request('/v1/records/' + file.id + '/related')).items[0].record.id,
    note.id,
  );
  await a.request('/v1/records/' + note.id, 'PATCH', { patch: { title: 'Revised' } });
  const feed = await a.request('/v1/sync');
  assert.equal(feed.items.length, 4);
  assert.equal((await a.request('/v1/sync?cursor=' + feed.cursor)).items.length, 0);
  console.log('Private bytes, relation and incremental feed passed.');
  const storage = await a.request('/v1/storage');
  assert.equal(storage.bytes, data.length);
  assert.equal(storage.account.used, data.length);
  const input = { format: 'markdown', content: '# Checklist\nCamera' };
  const imported = await a.request('/v1/import', 'POST', input);
  assert.equal((await a.request('/v1/import', 'POST', input)).items[0].id, imported.items[0].id);
  const old = await a.request('/v1/records/' + note.id + '/history');
  assert.equal(old.items.length, 2);
  await a.request('/v1/records/' + note.id, 'DELETE');
  assert.equal((await a.request('/v1/search?q=sunset')).items.length, 0);
  await a.request('/v1/records/' + note.id + '/restore', 'POST', { seq: old.items[0].seq });
  assert.equal((await a.request('/v1/search?q=sunset')).items.length, 1);
  console.log('Quotas, idempotent import, deletion and version restore passed.');
  await a.request('/v1/records/' + imported.items[0].id, 'DELETE');
  const addRecord = (type, payload) => a.request('/v1/records', 'POST', { type, payload });
  const payer = await addRecord('tupa.participant', { name: 'Payer' });
  const guest = await addRecord('tupa.participant', { name: 'Guest' });
  const amount = { day: '2026-12-20', currency: 'JPY' };
  const dinner = await addRecord('tupa.purchase', {
    purchase: {
      ...amount,
      totalMinor: 100,
      payers: [
        { participant: payer.id, minor: 90 },
        { participant: guest.id, minor: 10 },
      ],
      shares: [
        { participant: payer.id, minor: 50 },
        { participant: guest.id, minor: 50 },
      ],
    },
  });
  const repayment = { ...amount, from: guest.id, to: payer.id, purchaseId: dinner.id, minor: 40 };
  const original = await addRecord('tupa.repayment', { repayment });
  await addRecord('tupa.repaymentReversal', {
    reversal: { ...repayment, repaymentId: original.id },
  });
  await addRecord('tupa.repayment', { repayment });
  const selected = { participantId: payer.id, selected: true };
  const book = await addRecord('tupa.book', { title: 'Guide' });
  await addRecord('tupa.highlight', {
    highlight: { ...selected, bookId: book.id, excerpt: 'Chapter one' },
  });
  const place = await addRecord('tupa.place', { name: 'Harbour' });
  await addRecord('tupa.visit', { visit: { ...selected, placeId: place.id, day: amount.day } });
  await a.request('/v1/records/' + place.id, 'DELETE');
  const zoneId = payer.zoneId,
    purpose = 'finance.activity.v1';
  const binding = await a.request('/v1/me/bindings', 'POST', { zoneId, participantId: payer.id });
  await a.request('/v1/me/projection-policy', 'POST', { zoneId, purpose, enabled: true });
  const viewGrant = await a.request('/v1/me/projection-grants', 'POST', {
    bindingId: binding.id,
    purpose,
    appId: 'example.money',
  });
  assert.equal((await a.request('/v1/me/projection-grants')).items.length, 1);
  const archive = join(tmp, 'archive');
  const expected = { records: 14, assets: 1 };
  assert.deepEqual(await exportArchive(archive, a), expected);
  assert.deepEqual(await verifyArchive(archive), expected);
  const target = local ? await account(local, process.env.TUPA_RESTORE_BOOTSTRAP) : b;
  if (local) accounts.push(target);
  assert.deepEqual(await importArchive(archive, target), expected);
  // Retrying an interrupted restore must not add duplicate change events.
  assert.deepEqual(await importArchive(archive, target), expected);
  const restored = await target.request('/v1/sync');
  assert.equal(restored.items.length, expected.records);
  assert.equal(restored.hasMore, false);
  assert.notEqual(restored.zoneId, note.zoneId);
  const lines = await readFile(join(archive, 'records.ndjson'), 'utf8');
  for (const privateValue of [viewGrant.token, viewGrant.id, viewGrant.scope, binding.id])
    assert.ok(!lines.includes(privateValue));
  for (const route of ['bindings', 'projection-policy', 'projection-grants']) {
    assert.deepEqual((await target.request('/v1/me/' + route)).items, []);
  }
  const snapshots = new Map(
    lines
      .trimEnd()
      .split('\n')
      .map((line) => {
        const record = JSON.parse(line);
        return [record.id, { ...record, zoneId: restored.zoneId }];
      }),
  );
  assert.equal(snapshots.get(imported.items[0].id).deleted, true);
  assert.deepEqual(new Map(restored.items.map(({ record }) => [record.id, record])), snapshots);
  assert.equal((await target.request('/v1/records/' + note.id)).payload.title, 'Revised');
  assert.deepEqual(Buffer.from(await target.request('/v1/assets/' + hash)), data);
  assert.equal(
    (await target.request('/v1/records/' + file.id + '/related')).items[0].record.id,
    note.id,
  );
  console.log('Portable archive verified and restored.');
} finally {
  for (const a of accounts)
    await a.close().catch((e) => {
      console.error('Test account cleanup failed', e.message);
      process.exitCode = 1;
    });
  await rm(tmp, { recursive: true, force: true });
}
