import { it, expect } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';

async function setup() {
  const context = await fixture();
  const { client } = context;
  const person = await client.create('tupa.participant', { name: 'Person' });
  const zoneId = person.zoneId;
  const binding = await client.bindParticipant(zoneId, person.id);
  const purpose = 'places.visits.v1';
  const appId = 'example.maps';
  await client.setProjectionPolicy(zoneId, purpose, true);
  await client.createProjectionGrant({ appId, purpose, bindingId: binding.id });
  const issue = () =>
    client.createAppGrant({
      appId,
      zoneId,
      policy: { kind: 'place.name', recordTypes: ['tupa.place'] },
    });
  await issue();
  return { ...context, issue, appId, db: context.platform.db };
}

it('rolls back every grant family and audit write if the final deletion fails', async () => {
  const { client, appId, db } = await setup();
  const before = await client.authorizations();
  await db.run(
    "CREATE TRIGGER fail_group BEFORE DELETE ON projection_grants BEGIN SELECT RAISE(ABORT,'fixture'); END",
  );
  await expect(client.revokeApplication(appId)).rejects.toMatchObject({ status: 500 });
  expect(await client.authorizations()).toEqual(before);
  expect(await db.all("SELECT 1 FROM audit WHERE action LIKE '%revoked'")).toHaveLength(0);
});

it('revokes matching grants issued up to the transaction and leaves later consent intact', async () => {
  const { client, appId, issue, db, post } = await setup();
  const batch = db.batch.bind(db);
  db.batch = async (statements) => {
    db.batch = batch;
    await issue();
    return batch(statements);
  };
  const token = await post('me/tokens', { scope: 'write', label: appId });
  await client.revokeApplication(appId);
  const after = await client.authorizations();
  expect(after.apps).toEqual([]);
  expect(after.personalTokens).toMatchObject([{ id: token.id, scope: 'write' }]);
  await client.revokePersonalToken(token.id);
  const named = await issue();
  expect(await client.authorizations()).toMatchObject({
    personalTokens: [],
    apps: [{ appId, grants: [{ kind: 'evidence', id: named.id }] }],
  });
});

it('checks the caller session in the revocation transaction', async () => {
  const { client, appId, db } = await setup();
  const batch = db.batch.bind(db);
  db.batch = async (statements) => {
    await db.run("DELETE FROM sessions WHERE scope='session'");
    return batch(statements);
  };
  await expect(client.revokeApplication(appId)).rejects.toMatchObject({ status: 401 });
  expect(await db.all("SELECT 1 FROM sessions WHERE scope='evidence'")).toHaveLength(1);
  expect(await db.all('SELECT 1 FROM projection_grants')).toHaveLength(1);
});
