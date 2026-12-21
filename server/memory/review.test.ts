import { memoryLayers } from '@tupa/schemas/memory-layers';
import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { MemoryReview } from '@tupa/sdk/memory-review';
import { fixture } from '../runtime/test-installation';

async function sample() {
  const { client, transport, platform } = await fixture();
  const first = await client.create('tupa.book', { title: 'Irises' });
  const second = await client.create('tupa.book', { title: 'Daffodils' });
  const scope = {
    zoneId: first.zoneId,
    policy: { kind: 'book.title' as const, recordTypes: ['tupa.book' as const] },
  };
  const items = (await client.previewAppGrant(scope)).items;
  const sources = items.map((item) => item.ref);
  const appId = 'example.library';
  const grant = await client.createAppGrant({ zoneId: first.zoneId, appId, sources });
  const reader = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  const identity = {
    origin: platform.origin,
    accountId: (await client.account()).id,
    appId,
    zoneId: first.zoneId,
    grantId: grant.id,
  };
  const review = await MemoryReview.open(client, reader, identity);
  const candidate = { topic: 'garden.reference', claim: 'Irises', sources };
  const id = review.propose(candidate);
  async function decision(rowId = id) {
    const row = (await review.inspect()).find((item) => item.id === rowId);
    if (row?.state !== 'pending') throw Error('expected_pending');
    return {
      id: rowId,
      fingerprint: row.fingerprint,
      action: row.origin === 'correction' ? ('correct' as const) : ('confirm' as const),
      confirm: true as const,
    };
  }
  return {
    client,
    reader,
    identity,
    grant,
    id,
    review,
    decision,
    candidate,
    first,
    second,
    scope,
    items,
    transport,
  };
}

it('keeps inference private and makes confirmation specific to the reviewed proposal', async () => {
  const { client, review, candidate, decision, id, items } = await sample();
  expect(JSON.stringify(review)).toBe('{}');
  expect(await review.inspect()).toMatchObject([
    { id, state: 'pending', origin: 'inference', evidence: items },
  ]);
  expect(await review.usable()).toEqual([]);
  const approval = await decision();
  await expect(review.confirm({ ...approval, action: 'correct' })).rejects.toThrow(
    'memory_review_changed',
  );
  const another = review.propose({ ...candidate, claim: 'Daffodils' });
  await expect(review.confirm(approval)).rejects.toThrow('memory_review_changed');
  expect(await review.inspect()).toMatchObject([{ conflicts: [another] }, { conflicts: [id] }]);
  await expect(review.confirm(await decision())).rejects.toThrow('memory_conflict');
  review.withdraw(another);
  expect((await review.inspect())[1]).toEqual({ id: another, state: 'withdrawn' });
  await review.confirm(await decision());
  expect(await review.usable()).toMatchObject([{ id, state: 'confirmed', origin: 'inference' }]);
  review.reconsider(another);
  expect(await review.usable()).toEqual([]);
  expect((await client.pull()).items).toHaveLength(2);
  expect((await client.appGrants()).items).toHaveLength(1);
});

it('retains evidence and requires a separate correction approval before superseding', async () => {
  const { review, id, decision, items } = await sample();
  await review.confirm(await decision());
  const changed = review.correct(id, 'Daffodils');
  expect(await review.usable()).toEqual([]);
  const correction = await decision(changed);
  await expect(review.confirm({ ...correction, action: 'confirm' })).rejects.toThrow();
  await review.confirm(correction);
  expect((await review.inspect())[0]).toEqual({ id, state: 'superseded' });
  expect(await review.usable()).toMatchObject([
    { id: changed, claim: 'Daffodils', origin: 'correction', replaces: id, evidence: items },
  ]);
  review.withdraw(changed);
  expect(await review.usable()).toEqual([]);
  review.reconsider(changed);
  expect(await review.usable()).toEqual([]);
  await review.confirm(await decision(changed));
  expect(await review.usable()).toMatchObject([{ id: changed }]);
});

it('hides all claim and source details when any pinned revision changes or access is revoked', async () => {
  const { review, client, id, first, second, decision, grant, candidate } = await sample();
  await review.confirm(await decision());
  const ref = candidate.sources.find((source) => source.recordId === second.id)!;
  const other = review.propose({ ...candidate, sources: [ref], topic: 'garden.other' });
  const pending = await decision(other);
  await client.update(first.id, { title: 'Irises', author: 'Changed' });
  expect((await review.inspect())[0]).toEqual({ id, state: 'stale' });
  expect(await review.usable()).toEqual([]);
  await client.revokeAppGrant(grant.id);
  await expect(review.confirm(pending)).rejects.toThrow('memory_review_changed');
  expect(await review.inspect()).toEqual([
    { id, state: 'unavailable' },
    { id: other, state: 'unavailable' },
  ]);
});

it('rejects unauthorized references, hidden decision fields, ongoing grants and wrong identities', async () => {
  const { review, client, identity, reader, scope, candidate } = await sample();
  for (const invalid of [
    { ...candidate, state: 'confirmed' },
    { ...candidate, sources: [] },
    { ...candidate, sources: [{ ...candidate.sources[0]!, anchor: 'payload.author' }] },
    { ...candidate, sources: [{ ...candidate.sources[0]!, revision: identity.zoneId }] },
  ]) {
    expect(() => review.propose(invalid)).toThrow('invalid_memory_candidate');
  }
  const ongoing = await client.createAppGrant({ ...scope, appId: identity.appId });
  for (const invalid of [
    { ...identity, grantId: ongoing.id },
    { ...identity, appId: 'example.other' },
    { ...identity, origin: 'https://other.example' },
    { ...identity, accountId: identity.zoneId },
  ]) {
    await expect(MemoryReview.open(client, reader, invalid)).rejects.toThrow();
  }
});

it('fails closed for expired proposals, mismatched evidence values, outages and account switches', async () => {
  const { review, id, reader, candidate, client } = await sample();
  const expired = review.propose({ ...candidate, claim: 'Expired', expiresAt: Date.now() - 1 });
  expect((await review.inspect())[1]).toEqual({ id: expired, state: 'expired' });
  const original = reader.listEvidence.bind(reader);
  reader.listEvidence = async () => {
    const page = await original();
    page.items[0]!.value = 'Forged';
    return page;
  };
  const unavailable = { id, state: 'unavailable' };
  expect((await review.inspect())[0]).toEqual(unavailable);
  reader.listEvidence = async () => {
    throw Error('offline');
  };
  expect((await review.inspect())[0]).toEqual(unavailable);
  reader.listEvidence = async () => {
    const page = await original();
    client.credentials = { accessToken: '' };
    return page;
  };
  expect((await review.inspect())[0]).toEqual(unavailable);
  expect(() => review.propose(candidate)).toThrow();
});

it('discards concurrent reviews after withdrawal and stops accessing unused evidence', async () => {
  const { review, reader, id, decision } = await sample();
  const approval = await decision();
  const original = reader.listEvidence.bind(reader);
  let reads = 0;
  reader.listEvidence = async () => {
    reads++;
    const page = await original();
    review.withdraw(id);
    return page;
  };
  await expect(review.confirm(approval)).rejects.toThrow('memory_review_changed');
  expect(await review.inspect()).toEqual([{ id, state: 'withdrawn' }]);
  expect(reads).toBe(1);
});

it('restages exact provenance as a new private inference without copying authority or values', async () => {
  const { review, id, candidate, identity, grant, decision, client, reader } = await sample();
  await review.confirm(await decision());
  const changed = review.correct(id, 'A private preference');
  await review.confirm(await decision(changed));
  const doc = await review.document(changed);
  expect(doc).toEqual({
    version: 1,
    id: changed,
    createdAt: expect.any(Number),
    topic: candidate.topic,
    claim: 'A private preference',
    lineage: { kind: 'correction', previous: id },
    provenance: { version: 1, scope: identity, sources: candidate.sources },
  });
  for (const value of [grant.token, 'Irises', 'Daffodils'])
    expect(JSON.stringify(doc)).not.toContain(value);
  await expect(review.document(id)).rejects.toThrow('memory_unavailable');
  const next = await MemoryReview.open(client, reader, identity);
  const fresh = await next.restage(JSON.parse(JSON.stringify(doc)));
  expect(fresh).not.toBe(changed);
  expect(await next.usable()).toEqual([]);
  expect(await next.inspect()).toMatchObject([
    { id: fresh, state: 'pending', origin: 'inference' },
  ]);
  expect((await next.document(fresh)).lineage).toEqual({ kind: 'restaged', previous: changed });
  doc.provenance.sources.reverse();
  expect((await review.document(changed)).provenance.sources).toEqual(candidate.sources);
  expect((await client.pull()).items).toHaveLength(2);
});

it('refuses foreign, modified, expired or no longer live document sources', async () => {
  const { review, id, client, first, identity } = await sample();
  const doc = await review.document(id);
  const { provenance } = doc;
  const source = provenance.sources[0]!;
  for (const input of [
    { ...doc, version: 2 },
    { ...doc, state: 'confirmed' },
    { ...doc, lineage: { kind: 'correction', previous: id } },
    { ...doc, createdAt: 1, expiresAt: 2 },
    ...[
      { accountId: id },
      { grantId: id },
      { origin: 'invalid' },
      { origin: 'https://a:b@host.test' },
      { appId: 'example.forged' },
    ].map((override) => ({
      ...doc,
      provenance: { ...provenance, scope: { ...identity, ...override } },
    })),
    ...[
      { value: 'hidden' },
      { zoneId: id },
      { anchor: 'payload.author' },
      { method: 'ocr' },
      { revision: id },
    ].map((override) => ({
      ...doc,
      provenance: { ...provenance, sources: [{ ...source, ...override }] },
    })),
  ])
    await expect(review.restage(input)).rejects.toThrow(/memory/);
  await client.update(first.id, { title: 'Irises', author: 'Changed' });
  await expect(review.restage(doc)).rejects.toThrow('memory_unavailable');
  await expect(review.document(id)).rejects.toThrow('memory_unavailable');
  expect(await review.inspect()).toEqual([{ id, state: 'stale' }]);
});

it('withholds a document if the owner revokes the grant while reading evidence', async () => {
  const { review, id, reader, grant, client } = await sample();
  const doc = await review.document(id);
  const original = reader.listEvidence.bind(reader);
  reader.listEvidence = async () => {
    const page = await original();
    await client.revokeAppGrant(grant.id);
    return page;
  };
  await expect(review.document(id)).rejects.toThrow('memory_unavailable');
  await expect(review.restage(doc)).rejects.toThrow('memory_unavailable');
});

it('separates source projections, confirmed decisions and pending interpretations', async () => {
  const { review, id, items, decision, candidate } = await sample();
  const facts = items.map((item) => ({ ...item, basis: 'field' }));
  const sources = facts.map((item) => item.ref.digest);
  expect(await review.layers()).toEqual({
    version: 1,
    facts,
    confirmed: [],
    hidden: [],
    pending: [
      {
        ...candidate,
        id,
        sources,
        origin: 'inference',
        conflicts: [],
        disposition: 'awaiting_confirmation',
      },
    ],
  });
  await review.confirm(await decision());
  const changed = review.correct(id, 'Daffodils');
  const page = await review.layers();
  expect(page).toEqual({
    version: 1,
    facts,
    hidden: [],
    confirmed: [
      {
        ...candidate,
        id,
        sources,
        origin: 'inference',
        conflicts: [changed],
        disposition: 'conflict',
      },
    ],
    pending: [
      {
        ...candidate,
        id: changed,
        claim: 'Daffodils',
        origin: 'correction',
        replaces: id,
        sources,
        conflicts: [id],
        disposition: 'conflict',
      },
    ],
  });
  expect(memoryLayers.safeParse({ ...page, facts: facts.slice(1) }).success).toBe(false);
  expect(memoryLayers.safeParse({ ...page, pending: [] }).success).toBe(false);
  expect(
    memoryLayers.safeParse({
      ...page,
      facts: facts.map((item) => ({ ...item, basis: 'extraction' })),
    }).success,
  ).toBe(false);
  await review.confirm(await decision(changed));
  expect(await review.layers()).toMatchObject({
    facts,
    confirmed: [{ id: changed, origin: 'correction', disposition: 'eligible' }],
    pending: [],
    hidden: [{ id, state: 'superseded' }],
  });
  review.withdraw(changed);
  expect(await review.layers()).toEqual({
    version: 1,
    facts: [],
    pending: [],
    confirmed: [],
    hidden: [
      { id, state: 'superseded' },
      { id: changed, state: 'withdrawn' },
    ],
  });
});

it('does not surface unused, stale or revoked source values in layers', async () => {
  const { review, id, client, first, items, candidate, grant } = await sample();
  const other = items.find((item) => item.ref.recordId !== first.id)!;
  const next = review.propose({
    ...candidate,
    topic: 'other',
    claim: 'other',
    sources: [other.ref],
  });
  await client.update(first.id, { title: 'Changed' });
  const page = await review.layers();
  expect(page).toMatchObject({
    facts: [{ ...other, basis: 'field' }],
    pending: [{ id: next, disposition: 'awaiting_confirmation' }],
    hidden: [{ id, state: 'stale' }],
  });
  expect(JSON.stringify(page)).not.toContain('Irises');
  await client.revokeAppGrant(grant.id);
  expect(await review.layers()).toEqual({
    version: 1,
    facts: [],
    confirmed: [],
    pending: [],
    hidden: [
      { id, state: 'unavailable' },
      { id: next, state: 'unavailable' },
    ],
  });
});
