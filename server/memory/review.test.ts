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

async function reviewedAnswer() {
  const fixture = await sample();
  const { review, id, decision, items } = fixture;
  const other = review.propose({
    topic: 'second',
    claim: 'A second statement',
    sources: [items[1]!.ref],
  });
  await review.confirm(await decision(id));
  await review.confirm(await decision(other));
  const request = { question: 'What did I choose?', ids: [other, id] };
  const packet = await review.answer(request);
  if (packet.state !== 'answered') throw Error('expected_answer');
  return { ...fixture, request, packet, other };
}

it('binds multiple selected statements and shared citations to a live review', async () => {
  const { review, id, items, packet, other, request } = await reviewedAnswer();
  const [a, b] = items.map((item) => item.ref.digest);
  expect(packet).toEqual({
    version: 1,
    state: 'answered',
    question: request.question,
    statements: [
      {
        id: other,
        topic: 'second',
        claim: 'A second statement',
        citations: [b],
        fingerprint: expect.any(String),
      },
      {
        id,
        topic: 'garden.reference',
        claim: 'Irises',
        citations: [a, b],
        fingerprint: expect.any(String),
      },
    ],
    evidence: [items[1], items[0]],
  });
  expect(await review.verifyAnswer(request, JSON.parse(JSON.stringify(packet)))).toBe(true);
  expect(await review.resolveCitation(request, packet, b!)).toEqual(items[1]);
  expect(await review.resolveCitation(request, packet, 'f'.repeat(64))).toBeUndefined();
  const restricted = { ...request, ids: [other] };
  expect(await review.answer(restricted)).toMatchObject({
    state: 'answered',
    evidence: [items[1]],
  });
  expect(await review.verifyAnswer(restricted, packet)).toBe(false);
  expect(await review.verifyAnswer({ ...request, question: 'Another question' }, packet)).toBe(
    false,
  );
});

it('rejects altered text, omitted statements, swapped citations and forged evidence', async () => {
  const { review, packet, request, items } = await reviewedAnswer();
  const [first, second] = packet.statements;
  for (const invalid of [
    undefined,
    { ...packet, extra: 'arbitrary answer' },
    { ...packet, statements: [second] },
    { ...packet, statements: [{ ...first, claim: 'invented' }, second] },
    { ...packet, statements: [{ ...first, citations: [items[0]!.ref.digest] }, second] },
    { ...packet, statements: [second, first] },
    { ...packet, evidence: [{ ...items[1], value: 'forged' }, items[0]] },
    {
      ...packet,
      evidence: [
        { ...items[1], ref: { ...items[1]!.ref, revision: items[0]!.ref.revision } },
        items[0],
      ],
    },
  ])
    expect(await review.verifyAnswer(request, invalid)).toBe(false);
  expect(
    await review.resolveCitation(request, { ...packet, question: 'forged' }, items[1]!.ref.digest),
  ).toBeUndefined();
});

it('abstains on incomplete review and invalidates previous answers after decisions change', async () => {
  const { review, candidate, request, packet, id, client, grant } = await reviewedAnswer();
  const pending = review.propose({ ...candidate, topic: 'new' });
  const expired = review.propose({ ...candidate, topic: 'old', expiresAt: Date.now() - 1 });
  for (const [ids, reason] of [
    [[], 'invalid_selection'],
    [[id, id], 'invalid_selection'],
    [[grant.id], 'invalid_selection'],
    [[id, pending], 'pending'],
    [[id, expired], 'expired'],
  ] as const)
    expect(await review.answer({ ...request, ids: [...ids] })).toEqual({
      version: 1,
      state: 'abstained',
      reason,
    });
  const conflict = review.correct(id, 'different');
  expect(await review.answer(request)).toEqual({
    version: 1,
    state: 'abstained',
    reason: 'conflict',
  });
  expect(await review.verifyAnswer(request, packet)).toBe(false);
  review.withdraw(conflict);
  expect((await review.answer(request)).state).toBe('answered');
  expect(await review.verifyAnswer(request, packet)).toBe(false);
  review.withdraw(id);
  expect(await review.answer(request)).toEqual({
    version: 1,
    state: 'abstained',
    reason: 'withdrawn',
  });
  await client.revokeAppGrant(grant.id);
  expect(await review.answer(request)).toEqual({
    version: 1,
    state: 'abstained',
    reason: 'unavailable',
  });
});

it('withholds even unaffected citations if another selected source goes stale', async () => {
  const { review, packet, request, items, client } = await reviewedAnswer();
  await client.update(items[0]!.ref.recordId, { title: items[0]!.value, author: 'Changed' });
  expect(await review.answer(request)).toEqual({ version: 1, state: 'abstained', reason: 'stale' });
  expect(await review.verifyAnswer(request, packet)).toBe(false);
  expect(await review.resolveCitation(request, packet, items[1]!.ref.digest)).toBeUndefined();
});

it('discards a whole answer on concurrent review changes or session replacement', async () => {
  const { review, id, reader, packet, request } = await reviewedAnswer();
  const original = reader.listEvidence.bind(reader);
  reader.listEvidence = async () => {
    const result = await original();
    review.withdraw(id);
    return result;
  };
  expect(await review.answer(request)).toEqual({
    version: 1,
    state: 'abstained',
    reason: 'review_changed',
  });
  reader.credentials = { accessToken: '' };
  expect(await review.verifyAnswer(request, packet)).toBe(false);
  expect(await review.answer(request)).toEqual({
    version: 1,
    state: 'abstained',
    reason: 'unavailable',
  });
});

it('uses only existing reads and keeps the question and interpretation off the wire', async () => {
  const { client, reader, identity, candidate, transport } = await sample();
  const requests: { method: string; path: string; body: boolean }[] = [];
  const local: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    requests.push({ method: request.method, path: request.url, body: !!request.body });
    return transport(url, init);
  };
  const review = await MemoryReview.open(
    new TupaClient(identity.origin, client.credentials, local),
    new TupaClient(identity.origin, reader.credentials, local),
    identity,
  );
  const id = review.propose({ ...candidate, claim: 'owner_only_claim' });
  const [item] = await review.inspect();
  if (item?.state !== 'pending') throw Error('expected_pending');
  await review.confirm({ id, action: 'confirm', confirm: true, fingerprint: item.fingerprint });
  const input = { question: 'owner_only_question', ids: [id] };
  const packet = await review.answer(input);
  expect(await review.verifyAnswer(input, packet)).toBe(true);
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    expect(request.method).toBe('GET');
    expect(request.body).toBe(false);
    expect(request.path).not.toContain('owner_only');
  }
});
