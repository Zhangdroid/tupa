import { expect, it } from 'vite-plus/test';
import { TupaClient, previewDraftSource } from '@tupa/sdk';
import { fixture } from '../runtime/test-installation';

const event = {
  type: 'tupa.event',
  payload: {
    title: 'Visit',
    start: '2027-01-01T16:00:00Z',
    itineraryV1: { kind: 'stop', timeZone: 'Asia/Tokyo' },
  },
};

async function linked() {
  const { client, ...rest } = await fixture();
  const book = await client.create('tupa.book', { title: 'Private title' });
  const policy = { kind: 'book.title', recordTypes: ['tupa.book'] } as const;
  const scope = {
    zoneId: book.zoneId,
    policy: { kind: policy.kind, recordTypes: [...policy.recordTypes] },
  };
  const grant = await client.createAppGrant({ appId: 'example.digest', ...scope });
  const ref = (await client.previewAppGrant(scope)).items[0]!.ref;
  client.credentials.zoneId = (await client.createZone('Schedule')).id;
  const plan = await client.previewDraft(event);
  const confirm = { confirm: true, action: 'create', fingerprint: plan.fingerprint } as const;
  const link = await previewDraftSource(plan, { ref, grantId: grant.id });
  const choice = { confirm: true, action: 'link', fingerprint: link.fingerprint } as const;
  return { ...rest, client, plan, link, choice, confirm, book, grant };
}

it('requires an owner confirmation bound to the action, zone and exact reviewed bytes', async () => {
  const { client, plan, confirm, grant, transport, platform, post } = await linked();
  await expect(
    client.approveDraft(
      { ...plan, draft: { type: 'tupa.task', payload: { title: 'Tampered' } } },
      confirm,
    ),
  ).rejects.toThrow('draft_changed');
  await expect(client.approveDraft(plan, { ...confirm, fingerprint: '' })).rejects.toThrow(
    'draft_confirmation_required',
  );
  const pat = await post('me/tokens', { scope: 'write' });
  for (const token of [pat.token, grant.token]) {
    const limited = new TupaClient(
      platform.origin,
      { accessToken: token, zoneId: plan.zoneId },
      transport,
    );
    await expect(limited.approveDraft(plan, confirm)).rejects.toMatchObject({ status: 403 });
  }
  expect((await client.pull()).items).toEqual([]);
  client.credentials.zoneId = (await client.createZone('Elsewhere')).id;
  await expect(client.approveDraft(plan, confirm)).rejects.toThrow('draft_scope_changed');
  const other = new TupaClient(platform.origin, undefined, transport);
  await other.register('another@example.test', 'a separate test owner');
  await expect(other.approveDraft(plan, confirm)).rejects.toThrow('draft_scope_changed');
});

it('rejects model-supplied scopes, unsupported records, unexpected fields and invalid intervals', async () => {
  const { client } = await fixture();
  for (const input of [
    { ...event, id: client.credentials.zoneId },
    { ...event, source: 'private' },
    { ...event, zoneId: client.credentials.zoneId },
    { ...event, payload: { ...event.payload, amount: 1 } },
    { ...event, payload: { ...event.payload, end: '2026-03-02T01:00:00Z' } },
    {
      ...event,
      payload: {
        ...event.payload,
        itineraryV1: { ...event.payload.itineraryV1, secret: 'unknown' },
      },
    },
    { type: 'tupa.purchase', payload: { title: 'Payment' } },
  ])
    await expect(client.previewDraft(input)).rejects.toThrow('invalid_draft');
  expect((await client.pull()).items).toEqual([]);
});

it('replays approved records, links privately on separate approval, then undoes one revision', async () => {
  const { client, plan, link, choice, confirm, grant } = await linked();
  const [record, duplicate] = await Promise.all([
    client.approveDraft(plan, confirm),
    client.approveDraft(plan, confirm),
  ]);
  expect(record).toEqual(duplicate);
  expect((await client.entityReferences(plan.zoneId, plan.id)).items).toEqual([]);
  await expect(
    client.approveDraftSource(link, { ...choice, fingerprint: plan.fingerprint }),
  ).rejects.toThrow('draft_confirmation_required');
  const result = await client.approveDraftSource(link, choice);
  expect(await client.approveDraftSource(link, choice)).toEqual(result);
  expect((await client.entityReferences(plan.zoneId, plan.id)).items).toMatchObject([
    { id: result.id, value: 'Private title' },
  ]);
  const feed = await client.pull();
  expect(feed.items).toHaveLength(1);
  for (const secret of [grant.id, grant.token, link.source.ref.digest, 'Private title'])
    expect(JSON.stringify(feed)).not.toContain(secret);
  const undo = { ...confirm, action: 'undo' } as const;
  const removed = await client.undoDraft(plan, undo);
  expect(removed.deleted).toBe(true);
  expect(await client.undoDraft(plan, undo)).toEqual(removed);
  expect((await client.entityReferences(plan.zoneId, plan.id)).items).toEqual([]);
  expect((await client.history(plan.id)).items).toHaveLength(2);
  await expect(client.approveDraft(plan, confirm)).rejects.toThrow('draft_conflict');
  const [original] = (await client.history(plan.id)).items.slice(-1);
  await client.restore(plan.id, original!.seq);
  await expect(client.undoDraft(plan, undo)).rejects.toThrow('draft_conflict');
  expect((await client.get(plan.id)).deleted).toBe(false);
});

it('does not link or undo an edited target, including a no-op revision', async () => {
  const { client, plan, link, choice, confirm } = await linked();
  await client.approveDraft(plan, confirm);
  await client.update(plan.id, { title: 'Visit' });
  await expect(client.approveDraftSource(link, choice)).rejects.toMatchObject({ status: 409 });
  await expect(client.undoDraft(plan, { ...confirm, action: 'undo' })).rejects.toMatchObject({
    status: 409,
  });
  expect((await client.get(plan.id)).deleted).toBe(false);
});

it('a revoked source cannot be linked and its failure does not delete an approved draft', async () => {
  const { client, plan, link, choice, confirm, grant } = await linked();
  const record = await client.approveDraft(plan, confirm);
  await client.revokeAppGrant(grant.id);
  await expect(client.approveDraftSource(link, choice)).rejects.toMatchObject({ status: 404 });
  expect(await client.get(plan.id)).toEqual(record);
});
