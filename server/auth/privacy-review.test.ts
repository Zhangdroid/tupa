import { it, expect } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { reviewAccess, summarizeAccess } from '@tupa/sdk/privacy-review';
import { fixture } from '../runtime/test-installation';

async function setup() {
  const context = await fixture();
  const { client, post, transport, platform } = context;
  const book = await client.create('tupa.book', { title: 'private book marker' });
  const { zoneId } = book;
  const appId = 'example.hiddenreader';
  const input = { appId, zoneId };
  const preview = await client.previewAppGrant({
    zoneId,
    policy: { kind: 'book.title', recordTypes: ['tupa.book'] },
  });
  const ref = preview.items[0]!.ref;
  const selected = await client.createAppGrant({ ...input, sources: [ref], allowMcp: true });
  const policy = await client.createAppGrant({
    ...input,
    policy: { kind: 'event.time', recordTypes: ['tupa.booking', 'tupa.event'] },
  });
  const personal = await post('me/tokens', { label: appId, scope: 'write' });
  const scoped = await post('me/tokens', { label: 'private token name', zoneId });
  const person = await client.create('tupa.participant', { name: 'private participant' });
  const binding = await client.bindParticipant(zoneId, person.id);
  const purpose = 'places.visits.v1';
  await client.setProjectionPolicy(zoneId, purpose, true);
  const projection = await client.createProjectionGrant({ appId, bindingId: binding.id, purpose });
  const note = await client.create('tupa.note', {
    title: 'private note',
    content: 'private content',
  });
  const proposal = await client.createProposalGrant({
    ...input,
    recordId: note.id,
    fields: ['title'],
  });
  const second = new TupaClient(platform.origin, undefined, transport);
  await second.login('owner@example.test', 'only a disposable fixture');
  const requests: string[] = [];
  const owner = new TupaClient(platform.origin, client.credentials, async (url, init) => {
    requests.push(init?.method + ' ' + new Request(url).url.slice(platform.origin.length));
    const response = await transport(url, init);
    if (new Request(url).url.endsWith('/sessions')) {
      const sessions = (await response.json()) as { items: { device: string }[] };
      for (const session of sessions.items) session.device = 'private device';
      return Response.json(sessions);
    }
    return response;
  });
  return {
    ...context,
    owner,
    requests,
    second,
    appId,
    note,
    zoneId,
    selected,
    ref,
    policy,
    personal,
    scoped,
    projection,
    proposal,
  };
}

it('distinguishes exact credential scopes, explicit evidence MCP and proposal-only access', async () => {
  const {
    owner,
    requests,
    appId,
    note,
    zoneId,
    selected,
    ref,
    policy,
    personal,
    scoped,
    projection,
    proposal,
  } = await setup();
  const report = await reviewAccess(owner);
  expect(requests.sort()).toEqual([
    'GET /v1/me/app-grants',
    'GET /v1/me/authorizations',
    'GET /v1/me/bindings',
    'GET /v1/me/sessions',
  ]);
  expect(report.sessions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ scope: 'account', current: true, review: [] }),
      expect.objectContaining({ scope: 'account', current: false, review: ['other_login'] }),
    ]),
  );
  expect(report.personalTokens).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: personal.id,
        zoneId: null,
        scope: 'write',
        review: ['all_zones', 'record_write'],
      }),
      expect.objectContaining({ id: scoped.id, zoneId, scope: 'read', review: [] }),
    ]),
  );
  expect(report.apps.map((app) => app.appId)).toEqual([appId]);
  const grants = report.apps[0]!.grants;
  expect(grants.find((g) => g.id === selected.id)).toMatchObject({
    kind: 'evidence',
    zoneId,
    expiresAt: selected.expiresAt,
    review: ['evidence_mcp'],
    allowMcp: true,
    access: {
      selectionCount: 1,
      sources: [
        {
          recordId: ref.recordId,
          revision: ref.revision,
          kind: ref.kind,
          anchor: ref.anchor,
          method: ref.method,
        },
      ],
    },
  });
  expect(grants.find((g) => g.id === policy.id)).toMatchObject({
    kind: 'evidence',
    zoneId,
    allowMcp: false,
    review: ['ongoing_evidence'],
    access: { policy: { kind: 'event.time', recordTypes: ['tupa.booking', 'tupa.event'] } },
  });
  expect(grants.find((g) => g.id === projection.id)).toMatchObject({
    kind: 'projection',
    zoneId,
    bindingId: projection.bindingId,
    purpose: 'places.visits.v1',
    review: ['ongoing_projection'],
  });
  expect(grants.find((g) => g.id === proposal.id)).toMatchObject({
    kind: 'proposal',
    zoneId,
    recordId: note.id,
    type: 'tupa.note',
    fields: ['title'],
    review: [],
  });
  for (const marker of [
    'private',
    ref.digest,
    owner.credentials.accessToken,
    owner.credentials.refreshToken!,
    ...[selected, policy, personal, scoped, projection, proposal].map((grant) => grant.token),
  ])
    expect(JSON.stringify(report)).not.toContain(marker);
});

it('builds a counts-only summary without requesting references and reflects separate revocations', async () => {
  const { owner, requests, client, personal, appId, platform, transport } = await setup();
  const summary = await summarizeAccess(owner);
  expect(requests.sort()).toEqual(['GET /v1/me/authorizations', 'GET /v1/me/sessions']);
  expect(summary).toEqual({
    version: 1,
    sessions: 2,
    otherSessions: 1,
    personalTokens: 2,
    allZoneTokens: 1,
    writeTokens: 1,
    apps: 1,
    fixedEvidence: 1,
    ongoingEvidence: 1,
    mcpEvidence: 1,
    projections: 1,
    proposalOnly: 1,
  });
  const other = new TupaClient(platform.origin, undefined, transport);
  await other.register('other@example.test', 'a separate account secret');
  expect(await summarizeAccess(other)).toMatchObject({ apps: 0, sessions: 1, personalTokens: 0 });
  await client.revokeApplication(appId);
  expect(await summarizeAccess(owner)).toEqual({
    ...summary,
    apps: 0,
    fixedEvidence: 0,
    ongoingEvidence: 0,
    mcpEvidence: 0,
    projections: 0,
    proposalOnly: 0,
  });
  await client.revokePersonalToken(personal.id);
  requests.length = 0;
  expect(await reviewAccess(owner)).toMatchObject({
    apps: [],
    personalTokens: [{ scope: 'read' }],
  });
  expect(requests).toHaveLength(2);
});

it('withholds partial inventory across revocation, credential swaps and non-login credentials', async () => {
  const { owner, platform, transport, personal, selected, projection, proposal, client, second } =
    await setup();
  for (const { token } of [personal, selected, projection, proposal]) {
    const limited = new TupaClient(platform.origin, { accessToken: token }, transport);
    await expect(reviewAccess(limited)).rejects.toThrow(/^access_review_unavailable$/);
    await expect(summarizeAccess(limited)).rejects.toThrow(/^access_review_unavailable$/);
  }
  const originals = owner.appGrants.bind(owner);
  owner.appGrants = async () => {
    await client.revokeAppGrant(selected.id);
    return originals();
  };
  await expect(reviewAccess(owner)).rejects.toThrow(/^access_review_unavailable$/);
  const grants = owner.authorizations.bind(owner);
  owner.authorizations = async () => {
    const result = await grants();
    owner.credentials = second.credentials;
    return result;
  };
  await expect(summarizeAccess(owner)).rejects.toThrow(/^access_review_unavailable$/);
});

it('redacts server failures and unexpected fields instead of passing them to an agent', async () => {
  const { client, platform, transport } = await fixture();
  for (const result of [
    Response.json({ error: 'private message' }, { status: 403 }),
    Response.json({ version: 1, apps: [], personalTokens: [], token: 'private token' }),
  ]) {
    const owner = new TupaClient(platform.origin, client.credentials, async (url, init) =>
      new Request(url).url.endsWith('/authorizations') ? result : transport(url, init),
    );
    await expect(summarizeAccess(owner)).rejects.toThrow(/^access_review_unavailable$/);
  }
});
