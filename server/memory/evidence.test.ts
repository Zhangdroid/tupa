import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { fixture } from '../runtime/test-installation';
import { capabilityTask } from '../ai/capabilities';
import { digest } from '../core/platform';

async function booking() {
  const context = await fixture();
  const { app, client, transport } = context;
  const message = await client.create('tupa.email', {
    subject: 'Hotel booking',
    from: 'host@example.test',
    body: 'Check in on December 21, 2026 at 3:00 PM. Private door code: 1234.',
    confirmationId: 'STAY1234',
    sentAt: '2026-12-01T15:00:00Z',
  });
  await client.create('tupa.email', {
    subject: 'Unrelated',
    from: 'personal@example.test',
    body: 'Private message',
  });
  await client.processMemory();
  const hit = (await client.searchMemory({ q: 'hotel', day: '2026-12-21' })).items[0]!;
  const time = hit.evidence!.find((item) => item.ref.kind === 'event.time')!;
  const passage = hit.evidence!.find((item) => item.ref.kind === 'excerpt')!;
  const input = { appId: 'example.trips', zoneId: message.zoneId, sources: [time.ref] };
  const reader = (token: string) =>
    new TupaClient('https://example.test', { accessToken: token }, transport);
  const rpc = async (token: string, name?: string) => {
    const result = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: {} } : {},
      }),
    });
    return { status: result.status, text: await result.text() };
  };
  return { ...context, message, time, passage, input, reader, rpc };
}

it('shares one reviewed time without letting an app read or probe its source', async () => {
  const { client, input, reader, time, message, rpc, app, platform } = await booking();
  expect(time).toEqual({
    ref: {
      version: 1,
      zoneId: message.zoneId,
      recordId: message.id,
      revision: expect.any(String),
      kind: 'event.time',
      anchor: 'event.start',
      method: 'text',
      digest: expect.any(String),
    },
    value: '2026-12-21T23:00:00.000Z',
  });
  const misplaced = await app.request('/v1/me/tokens', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + client.credentials.accessToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  expect(misplaced.status).toBe(400);
  const { token, ...grant } = await client.createAppGrant(input);
  expect(grant.allowMcp).toBe(false);
  expect((await client.appGrants()).items).toEqual([grant]);
  const [stored] = await platform.db.all(
    'SELECT app_grant,token FROM sessions WHERE device=?',
    grant.id,
  );
  expect(JSON.stringify(stored)).not.toContain('1234.');
  expect(JSON.stringify(stored)).not.toContain(token);
  const trips = reader(token);
  expect(await trips.listEvidence()).toEqual({ version: 1, items: [time] });
  expect((await rpc(token)).status).toBe(403);
  for (const [method, path] of [
    ['GET', 'records/' + message.id],
    ['GET', 'records/' + message.id + '/history'],
    ['GET', 'search?q=door'],
    ['GET', 'sync'],
    ['GET', 'memory/status'],
    ['GET', 'assets'],
    ['GET', 'zones'],
    ['GET', 'me/app-grants'],
    ['POST', 'memory/search'],
    ['POST', 'me/app-grants'],
    ['POST', 'me/tokens'],
    ['POST', 'ai/invoke'],
    ['POST', 'records'],
  ] as const) {
    const result = await app.request('/v1/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(method === 'POST' ? { body: '{}' } : {}),
    });
    expect(result.status, path).toBe(403);
  }
  trips.credentials.zoneId = (await client.createZone('Another zone')).id;
  await expect(trips.listEvidence()).rejects.toMatchObject({ status: 403 });
  await expect(client.listEvidence()).rejects.toMatchObject({ status: 403 });
});

it('exposes a single MCP tool only on opt-in and revokes each grant independently', async () => {
  const { client, reader, input, time, passage, rpc } = await booking();
  const agent = await client.createAppGrant({ ...input, appId: 'example.agent', allowMcp: true });
  const editor = await client.createAppGrant({ ...input, sources: [passage.ref] });
  const menu = await rpc(agent.token);
  expect(menu.status).toBe(200);
  expect(menu.text).toContain('list_evidence');
  expect(menu.text).not.toMatch(/search_memory|get_record|create_record/);
  const evidence = await rpc(agent.token, 'list_evidence');
  expect(evidence.text).toContain(time.value);
  expect(evidence.text).not.toMatch(/door|booking|host@example|Private/);
  expect((await rpc(agent.token, 'get_record')).text).toContain('Tool get_record not found');
  await client.revokeAppGrant(agent.id);
  await expect(reader(agent.token).listEvidence()).rejects.toMatchObject({ status: 401 });
  expect((await rpc(agent.token, 'list_evidence')).status).toBe(401);
  expect((await reader(editor.token).listEvidence()).items).toEqual([passage]);
  expect((await client.appGrants()).items.map((item) => item.id)).toEqual([editor.id]);
});

it('validates every reference against the owning zone, content and live revision', async () => {
  const { client, platform, reader, input, time, passage, message } = await booking();
  const zoneId = (await client.createZone('New')).id;
  await expect(client.createAppGrant({ ...input, zoneId })).rejects.toMatchObject({ status: 400 });
  await expect(client.createAppGrant({ ...input, sources: [] })).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    client.createAppGrant({
      ...input,
      sources: [time.ref, { ...passage.ref, digest: '0'.repeat(64) }],
    }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    client.createAppGrant({ ...input, sources: [{ ...time.ref, anchor: 'payload.body:0' }] }),
  ).rejects.toMatchObject({ status: 409 });
  const other = reader('');
  await other.register('other@example.test', 'another disposable password');
  await expect(other.createAppGrant(input)).rejects.toMatchObject({ status: 404 });
  expect((await client.appGrants()).items).toEqual([]);
  const grant = await client.createAppGrant({ ...input, sources: [passage.ref, time.ref] });
  const trips = reader(grant.token);
  await other.revokeAppGrant(grant.id);
  await client.reindexMemory();
  await client.processMemory();
  expect((await trips.listEvidence()).items).toEqual([passage, time]);
  await client.update(message.id, { subject: 'Edited title' });
  expect((await trips.listEvidence()).items).toEqual([]);
  await client.processMemory();
  expect((await trips.listEvidence()).items).toEqual([]);
  await expect(client.createAppGrant(input)).rejects.toMatchObject({ status: 409 });
  const latest = (await client.searchMemory({ q: 'edited' })).items[0]!.evidence!;
  const renewed = reader(
    (await client.createAppGrant({ ...input, sources: latest.map((i) => i.ref) })).token,
  );
  expect((await renewed.listEvidence()).items).toEqual(latest);
  await client.delete(message.id);
  expect((await renewed.listEvidence()).items).toEqual([]);
  await platform.db.run("UPDATE sessions SET expires=0 WHERE scope='evidence'");
  await expect(trips.listEvidence()).rejects.toMatchObject({ status: 401 });
  expect((await client.appGrants()).items).toEqual([]);
});

it('suppresses a superseded booking without granting the replacement', async () => {
  const { client, reader, input } = await booking();
  const trips = reader((await client.createAppGrant(input)).token);
  await client.create('tupa.email', {
    subject: 'Cancelled',
    from: 'host@example.test',
    confirmationId: 'STAY1234',
    sentAt: '2026-12-02T15:00:00Z',
  });
  await client.processMemory();
  expect((await trips.listEvidence()).items).toEqual([]);
  await expect(client.createAppGrant(input)).rejects.toMatchObject({ status: 409 });
});

it('does not silently substitute a new OCR result for an approved excerpt', async () => {
  let text = 'Original text';
  const { client, transport } = await fixture(
    {
      version: 1,
      models: [
        {
          id: 'fixture',
          version: 1,
          transport: 'in-process',
          tasks: [capabilityTask('ocr', async () => ({ ocr: text }))],
        },
      ],
      profiles: [{ version: 1, id: 'local', protocol: 'fixture', model: 'mock', tasks: ['ocr'] }],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const assetId = await digest(bytes);
  await client.upload(assetId, bytes);
  const photo = await client.create('tupa.photo', { assetId });
  await client.processMemory();
  const item = (await client.searchMemory({ q: 'original' })).items[0]!.evidence![0]!;
  expect(item.ref).toMatchObject({ method: 'ocr', anchor: 'image:ocr' });
  const grant = await client.createAppGrant({
    zoneId: photo.zoneId,
    appId: 'example.reader',
    sources: [item.ref],
  });
  const reader = new TupaClient('https://example.test', { accessToken: grant.token }, transport);
  expect((await reader.listEvidence()).items).toEqual([item]);
  await expect(reader.download(assetId)).rejects.toMatchObject({ status: 403 });
  text = 'Different private data';
  await client.reindexMemory();
  await client.processMemory();
  expect((await reader.listEvidence()).items).toEqual([]);
});
