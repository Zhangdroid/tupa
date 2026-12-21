import { TupaClient } from '@tupa/sdk';
import { it, expect } from 'vite-plus/test';
import { id } from '../core/platform';
import { fixture } from '../runtime/test-installation';

async function review() {
  const context = await fixture();
  const {
    app,
    client,
    post,
    platform: { db },
  } = context;
  const note = await client.create('tupa.note', { title: 'Private', content: 'Original' });
  const grant = await post('me/proposal-grants', {
    zoneId: note.zoneId,
    recordId: note.id,
    appId: 'example.editor',
    fields: ['content'],
  });
  const body = { requestId: id(), patch: { content: 'Draft' } };
  const receipt = await post('ai/proposals', body, grant.token);
  const path = 'me/proposals/' + receipt.id;
  async function request(route: string, body: object, token = client.credentials.accessToken) {
    return app.request('/v1/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
  }
  const [target] = await db.all<{ expectedOp: string }>(
    'SELECT expected_op AS expectedOp FROM proposals WHERE id=?',
    receipt.id,
  );
  function duringCommit(action: () => Promise<unknown>) {
    const batch = db.batch.bind(db);
    db.batch = async (statements) => {
      if (statements.some(([sql]) => sql.includes('UPDATE proposals SET'))) {
        db.batch = batch;
        await action();
      }
      return batch(statements);
    };
  }
  async function approve() {
    return request(path + '/approve', target!);
  }
  return { ...context, grant, note, body, path, db, request, duringCommit, approve };
}

it.each(['expire', 'revoke', 'reject', 'reset', 'logout'])(
  'keeps the original note when %s races with owner approval',
  async (action) => {
    const { db, approve, grant, duringCommit, request, path, body } = await review();
    duringCommit(async () => {
      if (action === 'reject') return request(path + '/reject', {});
      if (action === 'reset') return db.run('UPDATE users SET auth_epoch=auth_epoch+1');
      if (action === 'logout') return db.run("DELETE FROM sessions WHERE scope='session'");
      return db.run(
        action === 'expire'
          ? 'UPDATE sessions SET expires=0 WHERE device=?'
          : 'DELETE FROM sessions WHERE device=?',
        grant.id,
      );
    });
    expect((await approve()).status).toBe(409);
    expect(await db.all('SELECT state,applied_op FROM proposals')).toEqual([
      { state: action === 'reject' ? 'rejected' : 'pending', applied_op: null },
    ]);
    expect(await db.all('SELECT seq FROM changes')).toHaveLength(1);
    if (['expire', 'reset', 'revoke'].includes(action))
      expect((await request('ai/proposals', body, grant.token)).status).toBe(401);
  },
);

it('blocks a changed operation even when the HLC and entire record document stayed identical', async () => {
  const { db, note, client, approve, duringCommit, request } = await review();
  duringCommit(async () => {
    const result = await request('sync', {
      operations: [
        {
          id: note.id,
          op: id(),
          patch: { title: 'Earlier offline edit' },
          clock: '1700000000000-000000-' + id(),
        },
      ],
    });
    expect(result.status).toBe(200);
    expect(await client.get(note.id)).toEqual(note);
  });
  expect((await approve()).status).toBe(409);
  expect(await db.all('SELECT state FROM proposals')).toEqual([{ state: 'pending' }]);
  expect(await client.get(note.id)).toEqual(note);
});

it('rolls back the edit, change feed and decision if recording the approval fails', async () => {
  const { approve, db, client, note } = await review();
  await db.run(`CREATE TRIGGER fail_decision BEFORE UPDATE OF state ON proposals
    BEGIN SELECT RAISE(ABORT,'simulated_failure'); END`);
  expect((await approve()).status).toBe(500);
  expect(await client.get(note.id)).toEqual(note);
  expect(await db.all('SELECT seq FROM changes')).toHaveLength(1);
  expect(await db.all('SELECT state FROM proposals')).toEqual([{ state: 'pending' }]);
  expect(await db.all("SELECT 1 FROM audit WHERE action='proposal_approved'")).toEqual([]);
  await db.run('DROP TRIGGER fail_decision');
  expect((await approve()).status).toBe(200);
  expect((await client.get(note.id)).payload.content).toBe('Draft');
});

it('removes drafts on deletion and avoids storing prior text or tokens in proposal history', async () => {
  const { db, grant, client, note } = await review();
  const rows = JSON.stringify(await db.all('SELECT * FROM proposals'));
  expect(rows.includes(grant.token)).toBe(false);
  expect(rows).not.toMatch(/Private|Original/);
  expect(JSON.stringify(await db.all('SELECT * FROM audit'))).not.toMatch(/Private|Original|Draft/);
  await client.delete(note.id);
  expect(await db.all('SELECT patch FROM proposals')).toEqual([{ patch: null }]);
  expect(await db.all("SELECT device FROM sessions WHERE scope='proposal'")).toEqual([]);
});

it('limits the SDK credential to submission and keeps approval on the owner client', async () => {
  const { client, platform, transport } = await fixture();
  const task = await client.create('tupa.task', { title: 'Read' });
  const grant = await client.createProposalGrant({
    appId: 'example.agent',
    zoneId: task.zoneId,
    recordId: task.id,
    fields: ['done'],
  });
  let requests = 0;
  const agent = new TupaClient(platform.origin, { accessToken: grant.token }, async (url, init) => {
    requests++;
    return transport(url, init);
  });
  await expect(agent.get(task.id)).rejects.toThrow('proposal_token_scope');
  await expect(agent.proposals()).rejects.toThrow('proposal_token_scope');
  const input = { requestId: id(), patch: { done: true } };
  agent.credentials = { accessToken: grant.token, zoneId: task.zoneId };
  await expect(agent.submitProposal(input)).rejects.toThrow('proposal_token_scope');
  expect(requests).toBe(0);
  agent.credentials = { accessToken: grant.token };
  const receipt = await agent.submitProposal(input);
  expect(requests).toBe(1);
  const [summary] = (await client.proposals({ limit: 1 })).items;
  expect(summary?.id).toBe(receipt.id);
  const details = await client.proposal(receipt.id);
  const approved = await client.approveProposal(receipt.id, details.expectedOp);
  expect((await client.get(task.id)).payload.done).toBe(true);
  await client.revokeProposalGrant(grant.id);
  expect(await client.proposalGrants()).toEqual({ items: [] });
  await client.undoProposal(receipt.id, approved.appliedOp!);
  expect((await client.get(task.id)).payload).toEqual(task.payload);
});
