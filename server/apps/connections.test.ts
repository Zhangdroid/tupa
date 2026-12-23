import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { reviewAccess } from '@tupa/sdk/privacy-review';
import { createApp } from '../api/app';
import { fixture } from '../runtime/test-installation';

const origin = 'https://example.test';
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
const verifier = 'v'.repeat(43);
const code_challenge = createHash('sha256').update(verifier).digest('base64url');
const notes = { type: 'tupa.note', mode: 'read' as const };
const minutes = 60_000;

afterEach(() => vi.useRealTimers());
const advance = (ms: number) =>
  vi.useFakeTimers({ now: Date.now() + ms, toFake: ['Date'], shouldAdvanceTime: true });

async function setup() {
  const base = await fixture();
  const platform = { ...base.platform, connectPage: 'https://example.test/connect' };
  const server = createApp(platform);
  const transport: typeof fetch = async (url, init) =>
    server.request(url instanceof URL ? url.href : url, init);
  const client = new TupaClient(origin, base.client.credentials, transport);
  const { zoneId } = await client.account();
  const register = async (redirect_uris: unknown = [callback], client_name = 'ChatGPT') => {
    const response = await server.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        redirect_uris,
        client_name,
        token_endpoint_auth_method: 'client_secret_post',
      }),
    });
    return { status: response.status, body: await response.json() };
  };
  const { client_id } = (await register()).body as { client_id: string };
  const request = {
    response_type: 'code' as const,
    client_id,
    redirect_uri: callback,
    code_challenge,
    code_challenge_method: 'S256' as const,
    state: 'opaque &=state',
    resource: origin + '/mcp',
    scope: 'mcp',
  };
  const approve = async (changes: object = {}) => {
    const approved = await client.approveConnection({
      request,
      zoneId,
      access: [notes],
      allowMemory: true,
      ...changes,
    });
    const url = new URL(approved.redirectUrl);
    return { ...approved, url, code: url.searchParams.get('code')! };
  };
  const post = async (path: string, fields: Record<string, string>) => {
    const response = await server.request('/oauth/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };
  const exchange = (code: string, changes: Record<string, string> = {}) =>
    post('token', {
      grant_type: 'authorization_code',
      code,
      client_id,
      redirect_uri: callback,
      code_verifier: verifier,
      resource: origin + '/mcp',
      ...changes,
    });
  const refresh = (refresh_token: string, changes: Record<string, string> = {}) =>
    post('token', { grant_type: 'refresh_token', refresh_token, client_id, ...changes });
  const rpc = (token: string, name?: string, args: object = {}) =>
    server.request('/mcp', {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {},
      }),
    });
  return {
    ...base,
    issue: base.post,
    platform,
    server,
    client,
    zoneId,
    request,
    register,
    approve,
    post,
    exchange,
    refresh,
    rpc,
  };
}
const invalidGrant = { status: 400, body: { error: 'invalid_grant' } };

it('stays off without an approval page and rejects an unsafe one', async () => {
  const { app, platform } = await fixture();
  for (const path of ['oauth-protected-resource/mcp', 'oauth-authorization-server'])
    expect((await app.request('/.well-known/' + path)).status).toBe(401);
  const response = await app.request('/mcp', { method: 'POST' });
  expect([response.status, response.headers.get('WWW-Authenticate')]).toEqual([401, null]);
  for (const connectPage of ['http://example.test/connect', 'connect', origin + '/c?x=1'])
    expect(() => createApp({ ...platform, connectPage })).toThrow('TUPA_CONNECT_PAGE');
});

it('leads a client from a refused request to approved memory', async () => {
  const { server, client, request, approve, exchange, rpc } = await setup();
  const note = await client.create('tupa.note', { title: 'Tea', content: 'green tea' });
  await client.create('tupa.task', { title: 'tea task' });
  while ((await client.processMemory()).processed);

  const refused = await rpc('');
  expect(refused.status).toBe(401);
  const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('WWW-Authenticate')!)![1];
  const resource = await (await server.request(metadata!)).json();
  expect(resource).toMatchObject({ resource: origin + '/mcp', authorization_servers: [origin] });
  const issuer = await (
    await server.request(origin + '/.well-known/oauth-authorization-server')
  ).json();
  expect(issuer).toMatchObject({
    issuer: origin,
    authorization_endpoint: origin + '/connect',
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  });

  const preview = await client.previewConnection(request);
  expect(preview).toMatchObject({
    appId: 'ai-client.com.chatgpt',
    clientName: 'ChatGPT',
    redirectHost: 'chatgpt.com',
    local: false,
  });
  const denied = new URL(preview.denyUrl).searchParams;
  expect([denied.get('error'), denied.get('state'), denied.get('iss')]).toEqual([
    'access_denied',
    request.state,
    origin,
  ]);

  const { url, code, id } = await approve();
  expect(url.origin + url.pathname).toBe(callback);
  expect([url.searchParams.get('state'), url.searchParams.get('iss')]).toEqual([
    request.state,
    origin,
  ]);
  const { status, body } = await exchange(code);
  expect(status).toBe(200);
  expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'mcp' });

  const found = await (await rpc(body.access_token, 'search_memory', { q: 'tea' })).text();
  expect(found).toContain(note.id);
  expect(found).not.toContain('tea task');
  // Tools that call other routes in process work, but the token itself does not.
  expect(await (await rpc(body.access_token, 'get_record', { id: note.id })).text()).toContain(
    'green tea',
  );
  for (const path of ['/v1/records/' + note.id, '/v1/app', '/v1/sync', '/v1/me']) {
    const direct = await server.request(path, {
      headers: { Authorization: 'Bearer ' + body.access_token },
    });
    expect([401, 403], path).toContain(direct.status);
  }

  const [group] = (await client.authorizations()).apps;
  expect(group).toMatchObject({
    appId: 'ai-client.com.chatgpt',
    grants: [{ id, access: [notes], connection: { clientName: 'ChatGPT' } }],
  });
  expect((await reviewAccess(client)).apps).toHaveLength(1);
  await client.revokeAppCredential(group!.appId, id);
  expect((await rpc(body.access_token)).status).toBe(401);
});

it('accepts only registered, unambiguous addresses', async () => {
  const { client, register, request } = await setup();
  for (const uri of [
    'http://chatgpt.com/cb',
    'https://chatgpt.com/cb#x',
    'https://user@chatgpt.com/cb',
    'https://chatgpt.com\\@evil.test/cb',
    'https:/chatgpt.com/cb',
    ' https://chatgpt.com/cb',
    'javascript:alert(1)',
    'http://localhost.evil.test/cb',
    'custom://callback',
  ])
    expect((await register([uri])).body, uri).toEqual({ error: 'invalid_redirect_uri' });
  expect((await register([])).status).toBe(400);

  const preview = (changes: object) => client.previewConnection({ ...request, ...changes });
  for (const [changes, message] of [
    [{ redirect_uri: callback + '/' }, 'invalid_redirect_uri'],
    [{ redirect_uri: 'https://evil.test/' }, 'invalid_redirect_uri'],
    [{ client_id: 'tupa_AAAA' }, 'invalid_client'],
    [{ client_id: 'https://chatgpt.com/client.json' }, 'invalid_client'],
    [{ resource: 'https://other.test/mcp' }, 'invalid_target'],
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ code_challenge: undefined }, 'invalid_request'],
  ] as const)
    await expect(preview(changes)).rejects.toMatchObject({ message });

  // A program on this device may use any port, but not another path.
  const local = await register(['http://localhost/callback'], 'Claude\u202E Code\n');
  const { client_id } = local.body as { client_id: string };
  expect(
    await preview({ client_id, redirect_uri: 'http://localhost:3118/callback' }),
  ).toMatchObject({
    appId: 'ai-client.local',
    clientName: 'Claude Code',
    redirectHost: 'localhost:3118',
    local: true,
  });
  await expect(
    preview({ client_id, redirect_uri: 'http://localhost:3118/other' }),
  ).rejects.toMatchObject({ message: 'invalid_redirect_uri' });
});

it('lets only a signed-in owner approve read access in their own space', async () => {
  const { server, client, approve, request, transport, issue } = await setup();
  await expect(approve({ access: [{ ...notes, mode: 'write' }] })).rejects.toMatchObject({
    status: 400,
  });
  await expect(approve({ access: [] })).rejects.toMatchObject({ status: 400 });
  const other = new TupaClient(origin, undefined, transport);
  await other.register('other@example.test', 'only a disposable fixture');
  await expect(approve({ zoneId: (await other.account()).zoneId })).rejects.toMatchObject({
    message: 'zone_not_found',
  });
  const pat = await issue('me/tokens', { scope: 'write' });
  for (const token of [undefined, pat.token]) {
    const response = await server.request('/v1/me/connections', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify({ request, zoneId: (await client.account()).zoneId, access: [notes] }),
    });
    expect([401, 403]).toContain(response.status);
  }
});

it('binds a code to its client, address, verifier and lifetime, once', async () => {
  const { approve, exchange, client, rpc, register } = await setup();
  const { code } = await approve();
  const { client_id } = (await register([callback], 'Another')).body as { client_id: string };
  for (const wrong of [
    { code_verifier: 'w'.repeat(43) },
    { client_id },
    { redirect_uri: 'https://chatgpt.com/other' },
  ])
    expect(await exchange(code, wrong)).toEqual(invalidGrant);
  expect((await exchange(code, { resource: origin })).body).toEqual({ error: 'invalid_target' });
  expect((await exchange(code, { grant_type: 'password' })).body).toEqual({
    error: 'unsupported_grant_type',
  });
  const { body } = await exchange(code);
  expect((await rpc(body.access_token)).status).toBe(200);
  // A replayed code means that someone else saw it. End the connection too.
  expect(await exchange(code)).toEqual(invalidGrant);
  expect((await rpc(body.access_token)).status).toBe(401);

  const late = await approve();
  advance(3 * minutes);
  expect(await exchange(late.code)).toEqual(invalidGrant);
  vi.useRealTimers();

  // Revoking the app covers an approval its client has not collected yet.
  const pending = await approve();
  await client.revokeApplication('ai-client.com.chatgpt');
  expect(await exchange(pending.code)).toEqual(invalidGrant);
});

it('rotates refresh tokens and ends the connection on later reuse', async () => {
  const { server, approve, exchange, refresh, rpc, client } = await setup();
  const { code } = await approve({ expiresInDays: 1 });
  const first = (await exchange(code)).body;
  const second = await refresh(first.refresh_token);
  expect(second.status).toBe(200);
  expect((await rpc(first.access_token)).status).toBe(401);
  expect((await rpc(second.body.access_token)).status).toBe(200);
  // An immediate retry fails without punishing the client.
  expect(await refresh(first.refresh_token)).toEqual(invalidGrant);
  expect((await rpc(second.body.access_token)).status).toBe(200);
  // A refresh token is neither a bearer token nor a login.
  expect((await rpc(second.body.refresh_token)).status).toBe(401);
  const login = await server.request('/v1/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: second.body.refresh_token.slice(4) }),
  });
  expect(login.status).toBe(401);

  advance(61 * minutes);
  expect((await rpc(second.body.access_token)).status).toBe(401);
  expect((await client.authorizations()).apps[0]?.grants).toHaveLength(1);
  const third = (await refresh(second.body.refresh_token)).body;
  expect((await rpc(third.access_token)).status).toBe(200);
  expect(await refresh(first.refresh_token)).toEqual(invalidGrant);
  expect((await rpc(third.access_token)).status).toBe(401);
  expect(await refresh(third.refresh_token)).toEqual(invalidGrant);
});

it('lasts a year or until the owner ends it, and forgets old refresh tokens', async () => {
  const { approve, exchange, refresh, rpc, platform, server } = await setup();
  await expect(
    approve({ expiresInDays: null, assetTypes: ['app.garden.photo'] }),
  ).rejects.toMatchObject({ status: 400 });
  const year = (await exchange((await approve({ expiresInDays: 365 })).code)).body;
  expect((await rpc(year.access_token)).status).toBe(200);
  await expect(approve({ expiresInDays: 367 })).rejects.toMatchObject({ status: 400 });

  let live = (await exchange((await approve({ expiresInDays: null })).code)).body;
  advance(3 * 366 * 24 * 60 * minutes);
  live = (await refresh(live.refresh_token)).body;
  expect((await rpc(live.access_token)).status).toBe(200);
  // Renewal extends the MCP lifetime without adding direct file or view access.
  for (const path of [
    '/v1/assets/' + '0'.repeat(64),
    '/v1/projections',
    '/v1/me/projection-grants',
  ]) {
    const direct = await server.request(path, {
      headers: { Authorization: 'Bearer ' + live.access_token },
    });
    expect([401, 403], path).toContain(direct.status);
  }
  const [spent] = await platform.db.all<{ expires: number }>(
    "SELECT max(expires) AS expires FROM connection_tokens WHERE kind='refresh'",
  );
  expect(spent!.expires).toBeLessThan(Date.now() + 91 * 24 * 60 * minutes);
});

it('gives concurrent refreshes one winner', async () => {
  const { approve, exchange, refresh, rpc } = await setup();
  const { body } = await exchange((await approve()).code);
  const results = await Promise.all([1, 2, 3].map(() => refresh(body.refresh_token)));
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  const winner = results.find((r) => r.status === 200)!;
  expect((await rpc(winner.body.access_token)).status).toBe(200);
});

it('ends with the approved lifetime, a password change or a client sign-out', async () => {
  const { approve, exchange, refresh, rpc, post, platform } = await setup();
  const out = (await exchange((await approve()).code)).body;
  expect((await post('revoke', { token: 'unknown' })).status).toBe(200);
  expect((await post('revoke', { token: out.refresh_token })).status).toBe(200);
  expect((await rpc(out.access_token)).status).toBe(401);

  const short = (await exchange((await approve({ expiresInDays: 1 })).code)).body;
  advance(25 * 60 * minutes);
  expect(await refresh(short.refresh_token)).toEqual(invalidGrant);
  vi.useRealTimers();

  const live = (await exchange((await approve()).code)).body;
  const pending = await approve();
  await platform.db.run("UPDATE users SET pass='changed'");
  expect((await rpc(live.access_token)).status).toBe(401);
  expect(await refresh(live.refresh_token)).toEqual(invalidGrant);
  expect(await exchange(pending.code)).toEqual(invalidGrant);
  // Nothing at rest can be used as a token.
  const stored = JSON.stringify(await platform.db.all('SELECT * FROM connection_tokens'));
  expect(stored).not.toContain(live.refresh_token.slice(4));
});

/** The body is JSON, or one server-sent event. */
const toolText = async (response: Response) => {
  const text = await response.text();
  return /^data: (.*)$/m.exec(text)?.[1] ?? text;
};

it('changes what a connected assistant may do, and only for the owner', async () => {
  const { server, client, platform, approve, exchange, refresh, rpc, issue, transport } =
    await setup();
  const connect = async () =>
    (await exchange((await approve()).code)).body as {
      access_token: string;
      refresh_token: string;
    };
  const [first, second] = [await connect(), await connect()];
  const tools = async (token: string) =>
    [...(await toolText(await rpc(token))).matchAll(/"name":"([a-z_]+)"/g)].map(([, name]) => name);
  expect(await tools(first.access_token)).not.toContain('propose_trip');
  const appId = 'ai-client.com.chatgpt';
  const before = (await client.authorizations()).apps[0]!.grants;

  // More: it may edit trips. Both of its connections change, and neither has to sign in again.
  await client.changeConnection(appId, { access: [], apps: [{ app: 'trip', mode: 'write' }] });
  for (const { access_token } of [first, second]) {
    expect(await tools(access_token)).toContain('propose_trip');
    expect(await tools(access_token)).not.toContain('get_record');
  }
  const after = (await client.authorizations()).apps[0]!.grants;
  expect(after).toEqual(
    before.map((grant) => ({
      ...grant,
      access: [],
      allowMemory: false,
      apps: [{ app: 'trip', mode: 'write' }],
    })),
  );
  // Less: what it may no longer do is gone at once, also after it renews its token.
  await client.changeConnection(appId, { access: [notes] });
  const renewed = (await refresh(first.refresh_token)).body as { access_token: string };
  for (const token of [renewed.access_token, second.access_token]) {
    expect(await tools(token)).not.toContain('propose_trip');
    expect(await tools(token)).toContain('get_record');
  }
  expect(
    await platform.db.all("SELECT device FROM audit WHERE action='app_access_changed'"),
  ).toHaveLength(4);

  const refused = (input: object, id = appId) =>
    client.changeConnection(id, input as { access: [] });
  await expect(refused({ access: [{ ...notes, mode: 'write' }] })).rejects.toMatchObject({
    status: 400,
  });
  await expect(refused({ access: [], apps: [] })).rejects.toMatchObject({ status: 400 });
  await expect(refused({ apps: [{ app: 'unknown', mode: 'read' }] })).rejects.toThrow(
    'unknown_app',
  );
  await expect(refused({ access: [notes] }, 'ai-client.example')).rejects.toMatchObject({
    status: 404,
  });
  const other = new TupaClient(origin, undefined, transport);
  await other.register('other@example.test', 'only a disposable fixture');
  await expect(other.changeConnection(appId, { access: [notes] })).rejects.toMatchObject({
    status: 404,
  });
  const pat = await issue('me/tokens', { scope: 'write' });
  // Least of all may an assistant give itself more.
  for (const token of [pat.token, renewed.access_token]) {
    const response = await server.request('/v1/me/connections/' + appId, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ access: [notes], apps: [{ app: 'trip', mode: 'write' }] }),
    });
    expect([401, 403]).toContain(response.status);
  }
  expect(await tools(renewed.access_token)).not.toContain('propose_trip');
});

it('lets an approved assistant write a trip, only as proposed, and undo it', async () => {
  const { server, client, approve, exchange, rpc, zoneId } = await setup();
  const connect = async (mode: 'read' | 'write') => {
    const { code } = await approve({
      access: [],
      apps: [{ app: 'trip', mode }],
      allowMemory: false,
    });
    return ((await exchange(code)).body as { access_token: string }).access_token;
  };
  const list = async (token: string) => {
    const { result } = JSON.parse(await toolText(await rpc(token))) as {
      result: { tools: { name: string }[] };
    };
    return result.tools.map(({ name }) => name).sort();
  };
  const call = async (token: string, name: string, args: object) => {
    const { result } = JSON.parse(await toolText(await rpc(token, name, args))) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    return result.isError ? result.content[0]!.text : JSON.parse(result.content[0]!.text);
  };
  await expect(approve({ access: [], apps: [{ app: 'unknown', mode: 'read' }] })).rejects.toThrow(
    'unknown_app',
  );
  await expect(approve({ access: [], apps: [] })).rejects.toThrow('invalid_request');

  const [reader, writer, stranger] = [
    await connect('read'),
    await connect('write'),
    await connect('write'),
  ];
  const reads = ['get_trip', 'list_trips'];
  expect(await list(reader)).toEqual(reads);
  expect(await list(writer)).toEqual(
    [
      ...reads,
      'apply_changes',
      'propose_expenses',
      'complete_proposal',
      'propose_trip',
      'propose_trip_changes',
      'recent_changes',
      'undo_changes',
    ].sort(),
  );
  const { changeSet } = await call(writer, 'propose_trip', {
    title: 'San Diego',
    destinations: [{ name: 'San Diego' }],
    timeZone: 'America/Los_Angeles',
  });
  expect(changeSet).toMatchObject({ status: 'proposed', clientName: 'ChatGPT' });
  expect(await call(reader, 'list_trips', {})).toEqual({ trips: [] });
  // Another connection cannot save it, and the token does not work outside MCP.
  expect(await call(stranger, 'apply_changes', { id: changeSet.id })).toBe('change_set_not_found');
  for (const path of ['', `/${changeSet.id}`])
    expect(
      (
        await server.request('/v1/change-sets' + path, {
          headers: { Authorization: 'Bearer ' + writer },
        })
      ).status,
    ).toBe(403);

  expect(await call(writer, 'apply_changes', { id: changeSet.id })).toMatchObject({
    changeSet: { status: 'applied' },
  });
  expect((await call(reader, 'list_trips', {})).trips).toMatchObject([{ title: 'San Diego' }]);
  expect((await client.changeSets()).items).toMatchObject([
    { id: changeSet.id, status: 'applied' },
  ]);
  expect(await call(writer, 'undo_changes', { id: changeSet.id })).toMatchObject({
    changeSet: { status: 'undone' },
  });
  expect(await call(reader, 'list_trips', {})).toEqual({ trips: [] });

  // The owner sees the grant, and what was done with it.
  const { apps } = await client.authorizations();
  expect(apps[0]!.grants).toContainEqual(
    expect.objectContaining({ zoneId, apps: [{ app: 'trip', mode: 'write' }] }),
  );
  const { items } = await client.accessAudit();
  expect(items.map(({ purpose }) => purpose)).toEqual(
    expect.arrayContaining(['read_app', 'propose_changes', 'apply_changes', 'undo_changes']),
  );
  await client.revokeApplication(apps[0]!.appId);
  expect((await rpc(writer)).status).toBe(401);
});
