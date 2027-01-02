import { createHash } from 'node:crypto';
import { TupaClient } from '@tupa/sdk';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { createApp } from '../../../server/api/app';
import { fixture } from '../../../server/runtime/test-installation';
import { readAddress } from './address';
import { CLIENT, REDIRECT, relay } from './relay';
import { sealer } from './seal';
import { TOOLS } from './tools';

const home = 'https://example.org';
const origin = 'https://mcp.tupa.one';
const resource = `${origin}/my/mcp`;
const verifier = 'v'.repeat(43);
const wanted = {
  response_type: 'code',
  client_id: CLIENT,
  redirect_uri: REDIRECT,
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  code_challenge_method: 'S256',
  state: 'opaque &=state',
  resource,
  scope: 'mcp',
};
const query = (changes: object = {}) =>
  new URLSearchParams({ ...wanted, ...changes } as Record<string, string>).toString();

afterEach(() => vi.useRealTimers());

/** A real server behind the relay, and a browser that remembers one cookie. */
async function setup() {
  const base = await fixture();
  const platform = { ...base.platform, origin: home, connectPage: `${home}/connect` };
  const server = createApp(platform);
  const asked: string[] = [];
  let isOff = false;
  const ask = async (url: string, init: RequestInit) => {
    asked.push(url);
    if (isOff || !url.startsWith(home)) throw Error('unreachable');
    expect(init.redirect).toBe('manual');
    return server.request(url, init);
  };
  let left = 20;
  const handle = relay({
    origin,
    sealer: sealer('ab'.repeat(32)),
    ask,
    page: async () => new Response('<html data-request="none">'),
    mayAsk: async () => left-- > 0,
  });
  const owner = new TupaClient(home, base.client.credentials, async (url, init) =>
    server.request(url instanceof URL ? url.href : url, init),
  );
  const { zoneId } = await owner.account();

  const get = (path: string, cookie = '') =>
    handle(new Request(origin + path, { headers: { Cookie: cookie } }));
  const start = (address: string, request = query(), from = origin) =>
    handle(
      new Request(`${origin}/my/start`, {
        method: 'POST',
        headers: { Origin: from, 'Content-Type': 'application/json' },
        body: JSON.stringify({ request, address }),
      }),
    );
  /** The person signs in at their own server and agrees. */
  const agree = async (to: string) => {
    const request = Object.fromEntries(new URL(to).searchParams) as never;
    const { redirectUrl } = await owner.approveConnection({
      request,
      zoneId,
      access: [{ type: 'tupa.note', mode: 'read' }],
      apps: [{ app: 'trip', mode: 'write' }],
      allowMemory: true,
    });
    return redirectUrl.replace(origin, '');
  };
  const begin = async () => {
    const started = await start('example.org');
    const { to } = (await started.json()) as { to: string };
    return { to, cookie: started.headers.get('Set-Cookie')!.split(';')[0]! };
  };
  const post = async (path: string, fields: Record<string, string>) => {
    const response = await handle(
      new Request(`${origin}/my/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
      }),
    );
    const text = await response.text();
    const body = (text ? JSON.parse(text) : {}) as Record<string, string>;
    return { status: response.status, body };
  };
  const exchange = (code: string, changes: Record<string, string> = {}) =>
    post('token', {
      grant_type: 'authorization_code',
      client_id: CLIENT,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      code,
      resource,
      ...changes,
    });
  const refresh = (refresh_token: string) =>
    post('token', { grant_type: 'refresh_token', client_id: CLIENT, refresh_token });
  const connect = async () => {
    const { to, cookie } = await begin();
    const back = await get(await agree(to), cookie);
    const code = new URL(back.headers.get('Location')!).searchParams.get('code')!;
    return { code, ...(await exchange(code)).body } as Record<
      'code' | 'access_token' | 'refresh_token',
      string
    >;
  };
  const rpc = (token: string, method = 'tools/list', params: object = {}) =>
    handle(
      new Request(resource, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }),
      }),
    );
  return {
    ...{ owner, asked, handle, get, start, agree, begin, post, exchange, refresh, connect, rpc },
    turnOff: (value: boolean) => (isOff = value),
  };
}

it('leads from ChatGPT to the own server and back', async () => {
  const { owner, handle, get, begin, agree, exchange, refresh, rpc } = await setup();
  await owner.create('tupa.note', { title: 'Tea', content: 'green tea' });

  const refused = await handle(new Request(resource, { method: 'POST' }));
  expect(refused.status).toBe(401);
  const described = /resource_metadata="([^"]+)"/.exec(refused.headers.get('WWW-Authenticate')!)!;
  const about = (await (await handle(new Request(described[1]!))).json()) as {
    resource: string;
    authorization_servers: string[];
  };
  expect(about).toMatchObject({ resource, authorization_servers: [`${origin}/my`] });
  const issuer = await get('/.well-known/oauth-authorization-server/my');
  expect(await issuer.json()).toMatchObject({
    issuer: `${origin}/my`,
    authorization_endpoint: `${origin}/my/authorize`,
    code_challenge_methods_supported: ['S256'],
  });

  const page = await get(`/my/authorize?${query()}`);
  expect([page.status, await page.text()]).toEqual([200, '<html data-request="ready">']);
  expect(page.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");

  const { to, cookie } = await begin();
  expect(to).toMatch(/^https:\/\/example\.org\/connect\?/);
  const back = await get(await agree(to), cookie);
  const answer = new URL(back.headers.get('Location')!);
  expect(answer.origin + answer.pathname).toBe(REDIRECT);
  expect(answer.searchParams.get('state')).toBe(wanted.state);
  expect(answer.searchParams.get('iss')).toBe(`${origin}/my`);

  const { status, body } = await exchange(answer.searchParams.get('code')!);
  expect([status, body.token_type]).toEqual([200, 'Bearer']);
  // Nobody who sees what ChatGPT holds can use it at the server itself.
  expect(JSON.stringify(body)).not.toMatch(/app_|apr_|example/);
  const listed = await (await rpc(body.access_token!)).text();
  expect(listed).toContain('list_trips');
  const found = await rpc(body.access_token!, 'tools/call', {
    name: 'search',
    arguments: { q: 'tea' },
  });
  expect(await found.text()).toContain('green tea');

  const next = await refresh(body.refresh_token!);
  expect(next.status).toBe(200);
  expect((await rpc(next.body.access_token!)).status).toBe(200);
  // The server knows it by its name, and can end it.
  const { apps } = await owner.authorizations();
  expect(apps[0]).toMatchObject({
    appId: 'ai-client.one.tupa.mcp',
    grants: [{ connection: { clientName: 'ChatGPT', redirectHost: 'mcp.tupa.one' } }],
  });
  await owner.revokeApplication('ai-client.one.tupa.mcp');
  const ended = await rpc(next.body.access_token!);
  expect([ended.status, ended.headers.get('WWW-Authenticate')]).toEqual([
    401,
    expect.stringContaining('resource_metadata'),
  ]);
  expect(await refresh(next.body.refresh_token!)).toMatchObject({
    status: 400,
    body: { error: 'invalid_grant' },
  });
});

it('knows every tool of a server, and passes on no other', async () => {
  const { connect, rpc, asked } = await setup();
  const { access_token: token } = await connect();
  const text = await (await rpc(token)).text();
  const line = text.startsWith('{') ? text : /^data: (.+)$/m.exec(text)![1]!;
  const { tools } = (
    JSON.parse(line) as {
      result: { tools: { name: string; annotations?: Record<string, unknown> }[] };
    }
  ).result;
  expect(tools.map(({ name }) => name).toSorted()).toEqual([...TOOLS].toSorted());
  // The directory of ChatGPT takes no tool that leaves one of these open.
  for (const { name, annotations } of tools)
    for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint'])
      expect(typeof annotations?.[hint], `${name} ${hint}`).toBe('boolean');
  const before = asked.length;
  expect(await (await rpc(token, 'tools/call', { name: 'send_mail' })).json()).toMatchObject({
    id: 7,
    error: { message: 'Unknown tool' },
  });
  expect(asked).toHaveLength(before);
});

it('gives nothing to a browser that did not type the address', async () => {
  const { get, begin, agree } = await setup();
  const [mine, other] = [await begin(), await begin()];
  const path = await agree(mine.to);
  for (const cookie of ['', other.cookie, `${mine.cookie}x`]) {
    const refused = await get(path, cookie);
    expect([refused.status, refused.headers.get('Location')]).toEqual([400, null]);
  }
  // Another server can't answer in place of the one that was asked.
  const swapped = path.replace(encodeURIComponent(home), encodeURIComponent('https://evil.org'));
  expect(swapped).not.toBe(path);
  expect((await get(swapped, mine.cookie)).status).toBe(400);
  expect((await get(path, mine.cookie)).status).toBe(302);
});

it('leads back to ChatGPT after a no', async () => {
  const { get, begin } = await setup();
  const cancelled = await get(`/my/cancel?${query()}`);
  const { to, cookie } = await begin();
  const state = new URL(to).searchParams.get('state')!;
  const denied = await get(
    `/my/callback?${new URLSearchParams({ error: 'access_denied', state, iss: home })}`,
    cookie,
  );
  for (const response of [cancelled, denied]) {
    const { origin: at, searchParams } = new URL(response.headers.get('Location')!);
    expect([at, searchParams.get('error'), searchParams.get('state')]).toEqual([
      'https://chatgpt.com',
      'access_denied',
      wanted.state,
    ]);
  }
});

it('refuses a request that is not from ChatGPT, and sends nobody to its address', async () => {
  const { get, start } = await setup();
  for (const changes of [
    { redirect_uri: 'https://evil.org/' },
    { redirect_uri: `${REDIRECT}/../evil` },
    { client_id: 'other' },
    { response_type: 'token' },
    { code_challenge_method: 'plain' },
    { code_challenge: 'short' },
    { resource: 'https://evil.org/mcp' },
    { state: 'x'.repeat(1501) },
  ]) {
    const page = await get(`/my/authorize?${query(changes)}`);
    expect([page.status, await page.text()]).toEqual([400, '<html data-request="invalid">']);
    const cancel = await get(`/my/cancel?${query(changes)}`);
    expect([cancel.status, cancel.headers.get('Location')]).toEqual([400, null]);
    expect(await (await start('example.org', query(changes))).json()).toEqual({
      problem: 'expired',
    });
  }
  expect((await get(`/my/authorize?${query()}&client_id=chatgpt`)).status).toBe(400);
  expect((await start('example.org', query(), 'https://evil.org')).status).toBe(403);
});

it('takes a code once, from the one who asked for it, and only for a while', async () => {
  const { connect, begin, agree, get, exchange, rpc } = await setup();
  const { code, access_token: token } = await connect();
  expect((await rpc(token)).status).toBe(200);
  // A second use means that two hold it, so the server ends the connection.
  expect((await exchange(code)).status).toBe(400);
  expect((await rpc(token)).status).toBe(401);

  const { to, cookie } = await begin();
  const back = await get(await agree(to), cookie);
  const fresh = new URL(back.headers.get('Location')!).searchParams.get('code')!;
  for (const changes of [
    { code_verifier: 'w'.repeat(43) },
    { redirect_uri: 'https://chatgpt.com/other' },
    { client_id: 'other' },
    { resource: 'https://evil.org' },
    // A valid code can already end in AA. Always change the test input.
    { code: `${fresh.slice(0, -2)}${fresh.endsWith('AA') ? 'BA' : 'AA'}` },
    { grant_type: 'refresh_token', refresh_token: fresh },
  ] as Record<string, string>[])
    expect((await exchange(fresh, changes)).status, JSON.stringify(changes)).toBeGreaterThan(399);
  vi.useFakeTimers({ now: Date.now() + 121_000, toFake: ['Date'] });
  expect((await exchange(fresh)).status).toBe(400);
});

it('keeps the connection while the server sleeps, and says so in words', async () => {
  const { connect, rpc, refresh, turnOff } = await setup();
  const { access_token: token, refresh_token } = await connect();
  turnOff(true);
  const answer = await rpc(token, 'tools/call', { name: 'list_trips', arguments: {} });
  expect(await answer.json()).toMatchObject({
    id: 7,
    result: {
      isError: true,
      content: [{ text: expect.stringContaining('example.org did not answer') }],
    },
  });
  expect((await rpc(token)).status).toBe(502);
  expect((await refresh(refresh_token)).status).toBe(503);
  turnOff(false);
  expect((await refresh(refresh_token)).status).toBe(200);
});

it('ends the connection at the server when ChatGPT ends it', async () => {
  const { connect, post, rpc } = await setup();
  const { access_token: token, refresh_token } = await connect();
  expect((await post('revoke', { token: refresh_token })).status).toBe(200);
  expect((await rpc(token)).status).toBe(401);
  expect((await post('revoke', { token: 'unknown' })).status).toBe(200);
});

it('says what is wrong with an address', async () => {
  const { start, asked } = await setup();
  const problem = async (address: string) =>
    ((await (await start(address)).json()) as { problem?: string }).problem;
  expect(await problem('')).toBe('empty');
  expect(await problem('192.168.1.4')).toBe('private');
  expect(await problem('mcp.tupa.one')).toBe('other');
  expect(asked).toEqual([]);
  expect(await problem('unknown.org')).toBe('silent');
  // A visitor can't make it ask without end.
  for (let turn = 0; turn < 20; turn++) await start('');
  expect(await problem('example.org')).toBe('limited');
});

it('reads addresses as people write them, and stays out of private networks', () => {
  for (const typed of ['my.tupa.one', ' https://my.tupa.one/trip/abc?x#y ', 'HTTPS://My.Tupa.One/'])
    expect(readAddress(typed)).toEqual({ origin: 'https://my.tupa.one' });
  expect(readAddress('nas.example.com:8443')).toEqual({ origin: 'https://nas.example.com:8443' });
  for (const typed of [
    ...['localhost', 'http://localhost:8787', 'nas.local', '127.0.0.1', '10.0.0.8', '[::1]'],
    ...['0x7f.1', '2130706433', '169.254.169.254', 'router', 'db.internal'],
  ])
    expect(readAddress(typed), typed).toEqual({ problem: 'private' });
  expect(readAddress('http://my.tupa.one')).toEqual({ problem: 'insecure' });
  for (const typed of [
    ...['ftp://my.tupa.one', 'javascript:alert(1)', 'https://a:b@my.tupa.one', 'my.tupa.one:22'],
    ...['two words.com', 'name@example.com', 'localhost.'],
  ])
    expect(readAddress(typed), typed).toEqual({ problem: 'invalid' });
  expect(readAddress('http://localhost:8787', true)).toEqual({ origin: 'http://localhost:8787' });
});

it('never trusts a server that is something else', async () => {
  const answers: Record<string, () => Response> = {
    page: () => new Response('<h1>Hello</h1>'),
    elsewhere: () => Response.redirect('https://evil.org'),
    large: () => new Response(new Uint8Array(100_000)),
  };
  for (const [name, answer] of Object.entries(answers)) {
    const handle = relay({
      origin,
      sealer: sealer('ab'.repeat(32)),
      ask: async () => answer(),
      page: async () => new Response(''),
      mayAsk: async () => true,
    });
    const response = await handle(
      new Request(`${origin}/my/start`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: query(), address: 'example.org' }),
      }),
    );
    expect(await response.json(), name).toEqual({ problem: 'other' });
  }
});

it('opens a seal only for what it was made for', async () => {
  const { seal, open } = sealer('ab'.repeat(32));
  const sealed = await seal('refresh', { server: home }, Date.now() + 1000);
  expect(await open('refresh', sealed)).toMatchObject({ server: home });
  expect(await open('access', sealed)).toBeUndefined();
  expect(await sealer('cd'.repeat(32)).open('refresh', sealed)).toBeUndefined();
  expect(await open('refresh', await seal('refresh', {}, Date.now() - 1))).toBeUndefined();
  expect(() => sealer('')).toThrow('RELAY_KEY');
});
