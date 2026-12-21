import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { fixture } from '../runtime/test-installation';
import { id } from '../core/platform';

it('restricts a proposal credential to submission and requires an explicit owner decision', async () => {
  const { client, transport } = await fixture();
  const task = await client.create('tupa.task', { title: 'Read', done: false });
  const grant = await client.createProposalGrant({
    appId: 'example.agent',
    zoneId: task.zoneId,
    recordId: task.id,
    fields: ['done'],
  });
  expect((await client.proposalGrants()).items[0]?.id).toEqual(grant.id);
  let requests = 0;
  const agent = new TupaClient(
    'https://example.test',
    { accessToken: grant.token },
    async (url, init) => {
      requests++;
      return transport(url, init);
    },
  );
  await expect(agent.proposals()).rejects.toThrow('proposal_token_scope');
  await expect(agent.get(task.id)).rejects.toThrow('proposal_token_scope');
  expect(requests).toBe(0);
  const first = await agent.submitProposal({ requestId: id(), patch: { done: true } });
  expect((await client.proposals()).items[0]?.id).toBe(first.id);
  const detail = await client.proposal(first.id);
  expect(detail.before).toEqual({ done: false });
  expect((await client.get(task.id)).payload.done).toBe(false);
  const accepted = await client.approveProposal(first.id, detail.expectedOp);
  expect((await client.get(task.id)).payload.done).toBe(true);
  expect((await client.undoProposal(first.id, accepted.appliedOp!)).state).toBe('undone');
  expect((await client.get(task.id)).payload.done).toBe(false);
  const second = await agent.submitProposal({ requestId: id(), patch: { done: true } });
  expect((await client.rejectProposal(second.id)).state).toBe('rejected');
  await client.revokeProposalGrant(grant.id);
  await expect(
    agent.submitProposal({ requestId: id(), patch: { done: true } }),
  ).rejects.toMatchObject({ status: 401 });
});

it('wakes a waiting SDK client for approved drafts and preserves its sync cursor', async () => {
  const { client, transport } = await fixture();
  const task = await client.create('tupa.task', { title: 'Book', done: false });
  const grant = await client.createProposalGrant({
    appId: 'example.agent',
    zoneId: task.zoneId,
    recordId: task.id,
    fields: ['done'],
  });
  const agent = new TupaClient('https://example.test', { accessToken: grant.token }, transport);
  const before = (await client.pull()).cursor;
  const first = await agent.submitProposal({ requestId: id(), patch: { done: true } });
  expect(await client.watchSync(before, 0)).toEqual({ changed: false });
  const waiting = client.watchSync(before, 2000);
  const detail = await client.proposal(first.id);
  const approval = await client.approveProposal(first.id, detail.expectedOp);
  expect(await waiting).toEqual({ changed: true });
  const page = await client.pull(before);
  expect(page.items).toHaveLength(1);
  const cancelled = new AbortController();
  cancelled.abort();
  await expect(client.watchSync(page.cursor, 100, cancelled.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  const more = client.watchSync(page.cursor, 2000);
  await client.undoProposal(first.id, approval.appliedOp!);
  expect(await more).toEqual({ changed: true });
  expect((await client.pull(page.cursor)).items).toHaveLength(1);
});
