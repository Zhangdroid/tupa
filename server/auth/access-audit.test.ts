import { it, expect } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { digest, type Arg, type DB } from '../core/platform';
import { fixture } from '../runtime/test-installation';

function afterAudit(db: DB, revoke: () => Promise<void>) {
  const all = db.all.bind(db);
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.includes('INSERT INTO access_audit')) {
      db.all = all;
      await revoke();
    }
    return rows;
  };
}

async function example() {
  const context = await fixture();
  const { client, platform, transport } = context;
  const place = await client.create('tupa.place', { name: 'Secret Street' });
  const grant = await client.createAppGrant({
    appId: 'example.places',
    zoneId: place.zoneId,
    policy: { kind: 'place.name', recordTypes: ['tupa.place'] },
  });
  const reader = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  return { ...context, reader, grant, place };
}

it('checks evidence authority after the audit insert and records a late denial', async () => {
  const {
    client,
    reader,
    grant,
    platform: { db },
  } = await example();
  afterAudit(db, () => client.revokeAppGrant(grant.id));
  await expect(reader.listEvidence()).rejects.toMatchObject({ status: 401 });
  expect(await db.all('SELECT result FROM access_audit')).toEqual([{ result: 'denied' }]);
});

it('checks projection authority after the audit insert', async () => {
  const { client, transport, platform } = await fixture();
  const who = await client.create('tupa.participant', { name: 'Viewer' });
  const binding = await client.bindParticipant(who.zoneId, who.id);
  const purpose = 'places.visits.v1';
  await client.setProjectionPolicy(who.zoneId, purpose, true);
  const grant = await client.createProjectionGrant({
    appId: 'example.app',
    bindingId: binding.id,
    purpose,
  });
  const reader = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  afterAudit(platform.db, () => client.revokeProjectionGrant(grant.id));
  await expect(reader.projectionPage()).rejects.toMatchObject({ status: 401 });
  expect(await platform.db.all('SELECT result FROM access_audit')).toEqual([{ result: 'denied' }]);
});

it('stores only account-scoped metadata and never stores bearer hashes or source fields', async () => {
  const {
    client,
    reader,
    grant,
    place,
    platform: { db },
  } = await example();
  const owner = await client.account();
  await Promise.all(Array.from({ length: 5 }, () => reader.listEvidence()));
  const rows = await db.all('SELECT * FROM access_audit ORDER BY seq');
  expect(rows).toEqual(
    Array.from({ length: 5 }, (_, index) => ({
      user: owner.id,
      seq: index + 1,
      at: expect.any(Number),
      recipient: 'evidence',
      source: 'http',
      app: grant.appId,
      grant_id: grant.id,
      purpose: 'place.name',
      result: 'ok',
    })),
  );
  const stored = JSON.stringify(rows);
  for (const value of [
    grant.token,
    await digest(grant.token),
    place.id,
    place.zoneId,
    'Secret Street',
  ])
    expect(stored.includes(value)).toBe(false);
});

it('does not release evidence if audit storage fails', async () => {
  const {
    reader,
    platform: { db },
  } = await example();
  await db.run('DROP TABLE access_audit');
  await expect(reader.listEvidence()).rejects.toMatchObject({
    status: 503,
    message: 'audit_unavailable',
  });
});

it('records only registered tool names and blocks data after a late MCP revocation', async () => {
  const { client, platform, post, app } = await fixture();
  const account = await client.account();
  const token = await post('me/tokens', { scope: 'write', label: 'Private agent' });
  const invoke = async (name: string, args: object) => {
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer ' + token.token,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    return response.text();
  };
  expect(
    await invoke('create_note', { title: 'PrivateTitle', content: 'Confidential body' }),
  ).toContain('PrivateTitle');
  afterAudit(platform.db, async () => {
    await platform.db.run('DELETE FROM sessions WHERE device=?', token.id);
  });
  const denied = await invoke('search', { q: 'PrivateTitle' });
  expect(denied).not.toContain('Confidential body');
  const rows = await platform.db.all('SELECT * FROM access_audit ORDER BY seq');
  expect(rows).toEqual(
    ['create_note', 'search'].map((purpose, index) => ({
      user: account.id,
      seq: index + 1,
      at: expect.any(Number),
      source: 'mcp',
      recipient: 'write',
      app: null,
      grant_id: token.id,
      purpose,
      result: index === 0 ? 'ok' : 'denied',
    })),
  );
  const page = await client.accessAudit({ grantId: token.id, limit: 1 });
  expect(page.items[0]).toMatchObject({ purpose: 'search', result: 'denied' });
  expect(page.next).toBe(2);
});
