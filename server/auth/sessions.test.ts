import { it, expect } from 'vite-plus/test';
import { id } from '../core/platform';
import { fixture } from '../runtime/test-installation';

it('keeps refreshable logins visible, and cannot revoke one after losing the actor', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  await db.run(`INSERT INTO sessions(token,user,device,refresh,expires,until_ms,scope,created)
    SELECT 'stale',user,device,'refresh',0,until_ms,scope,created FROM sessions WHERE scope='session'`);
  const { items } = await client.loginSessions();
  const target = items.find((item) => !item.current)!;
  expect(target.deviceSessions).toBe(2);
  const batch = db.batch.bind(db);
  db.batch = async (statements) => {
    await db.run("DELETE FROM sessions WHERE token!='stale'");
    return batch(statements);
  };
  await client.revokeSession(target.id);
  expect(await db.all("SELECT 1 FROM sessions WHERE token='stale'")).toHaveLength(1);
  expect(await db.all("SELECT 1 FROM audit WHERE action='session_revoked'")).toEqual([]);
});

it('counts only private pointers attached to the exact issuer and app', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  const record = await client.create('tupa.place', { name: 'Location' });
  const zoneId = record.zoneId;
  const appId = 'example.one';
  const grant = await client.createAppGrant({
    appId,
    zoneId,
    policy: { kind: 'place.name', recordTypes: ['tupa.place'] },
  });
  const zone = id();
  await db.run("INSERT INTO zones SELECT ?,space,'Other' FROM zones WHERE id=?", zone, zoneId);
  await db.run(
    `INSERT INTO records SELECT ?,id,type,doc,op,stamp,occurred,deleted,search,source FROM records WHERE id=?`,
    zone,
    record.id,
  );
  await db.run(
    `INSERT INTO private_references SELECT ?,user,?,?,token,?,?, '{}','sample'
    FROM sessions WHERE device=?`,
    id(),
    zone,
    record.id,
    zoneId,
    record.id,
    grant.id,
  );
  expect((await client.authorizationImpact(appId)).privateReferences).toBe(1);
  expect((await client.authorizationImpact(appId + '.extra')).privateReferences).toBe(0);
  await client.revokeApplication(appId);
  expect((await client.authorizationImpact(appId)).privateReferences).toBe(0);
});
