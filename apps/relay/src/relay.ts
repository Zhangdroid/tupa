import { type AddressProblem, readAddress } from './address';
import { random, type Sealer, sha256 } from './seal';
import {
  type Ask,
  askTokens,
  endTokens,
  findServer,
  introduce,
  ServerFailure,
  type ServerProblem,
  type Tokens,
} from './server';
import { TOOLS } from './tools';

/*
 * One address that ChatGPT knows, for the servers of everyone. README.md says how it works and why.
 */

/** Below this path on the host. The rest of it belongs to the Trip connector. */
const BASE = '/my';
/** The one client. Its public name says nothing secret, and PKCE protects what it receives. */
export const CLIENT = 'chatgpt';
const CLIENT_NAME = 'ChatGPT';
/**
 * Where ChatGPT takes answers for this plugin, as its page at OpenAI shows it. Every connector has an
 * address of its own, and any other one could belong to someone else.
 */
export const REDIRECT = 'https://chatgpt.com/connector/oauth/VzlAFcXSKyn4';

const SCOPE = 'mcp';
const MINUTE = 60_000;
/** Long enough to find a password or to make an account. */
const VISIT = 60 * MINUTE;
const CODE = 2 * MINUTE;
/** The server decides when a connection ends. This only has to be later. */
const REFRESH = 100 * 366 * 24 * 60 * MINUTE;
const LARGEST_CALL = 256 * 1024;

export interface Setup {
  /** Such as `https://mcp.tupa.one`. */
  origin: string;
  sealer: Sealer;
  /** Fetches from the server of a person. */
  ask: Ask;
  /** The page that asks for the address. */
  page: () => Promise<Response>;
  /** Whether this address may still ask. It protects the servers of others from someone who guesses. */
  mayAsk: (address: string) => Promise<boolean>;
  isLocal?: boolean;
}

/** What the page says when it can't go on. */
export type Problem = AddressProblem | ServerProblem | 'limited' | 'expired';

interface Wanted {
  redirect: string;
  challenge: string;
  state?: string;
}
interface Visit extends Wanted {
  /** Comes back from the server and has to be the one of this browser. */
  key: string;
  server: string;
  client: string;
  verifier: string;
}
interface Code {
  server: string;
  client: string;
  code: string;
  verifier: string;
  redirect: string;
  challenge: string;
}
interface Access {
  server: string;
  token: string;
}
interface Refresh extends Access {
  client: string;
}

const HEADERS = {
  'Cache-Control': 'no-store, no-transform',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const PAGE_HEADERS = {
  ...HEADERS,
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Robots-Tag': 'noindex',
};
const json = (body: object, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...HEADERS, ...headers } });
const go = (to: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 302, headers: { ...HEADERS, ...headers, Location: to } });

/** The fields of a form or a query, or nothing when one is there twice. */
const fieldsOf = (params: URLSearchParams) => {
  const all = [...params];
  const fields: Partial<Record<string, string>> = Object.fromEntries(all);
  return Object.keys(fields).length === all.length ? fields : undefined;
};
const cookieName = (key: string) => `__Host-tupa-${key.slice(0, 12)}`;
const cookieOf = (request: Request, name: string) =>
  request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((one) => one.startsWith(`${name}=`))
    ?.slice(name.length + 1);

export function relay(setup: Setup) {
  const { origin, sealer, ask, isLocal = false } = setup;
  const issuer = origin + BASE;
  const resource = `${issuer}/mcp`;
  const callback = `${issuer}/callback`;
  const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${BASE}/mcp", scope="${SCOPE}"`;

  /** What ChatGPT asks for, or nothing when a word of it is not as it should be. */
  const readRequest = (params: URLSearchParams): Wanted | undefined => {
    const fields = fieldsOf(params);
    if (!fields) return;
    const { redirect_uri: redirect, code_challenge: wanted, state } = fields;
    if (
      fields.response_type !== 'code' ||
      fields.client_id !== CLIENT ||
      redirect !== REDIRECT ||
      !wanted ||
      !/^[\w-]{43}$/.test(wanted) ||
      fields.code_challenge_method !== 'S256' ||
      (fields.resource !== undefined && fields.resource !== resource) ||
      // The cookie has to hold it.
      (state !== undefined && state.length > 1500)
    )
      return;
    return { redirect, challenge: wanted, ...(state !== undefined && { state }) };
  };
  const answerTo = ({ redirect, state }: Wanted, values: Record<string, string>) => {
    const url = new URL(redirect);
    for (const [name, value] of Object.entries(values)) url.searchParams.set(name, value);
    if (state !== undefined) url.searchParams.set('state', state);
    url.searchParams.set('iss', issuer);
    return url.href;
  };

  const showPage = async (request: 'ready' | 'invalid' | 'expired' | 'none') => {
    const page = await setup.page();
    if (!page.ok) return json({ error: 'temporarily_unavailable' }, 503);
    return new Response(
      (await page.text()).replace('data-request="none"', `data-request="${request}"`),
      { status: request === 'invalid' || request === 'expired' ? 400 : 200, headers: PAGE_HEADERS },
    );
  };

  /** The page sends the address here and learns where the browser goes next. */
  async function start(request: Request) {
    const refuse = (problem: Problem, status = 400) => json({ problem }, status);
    // Only our own page may start, so that nobody is sent somewhere without having typed it.
    if (
      request.headers.get('Origin') !== origin ||
      request.headers.get('Content-Type') !== 'application/json'
    )
      return refuse('invalid', 403);
    if (!(await setup.mayAsk(request.headers.get('CF-Connecting-IP') ?? '')))
      return refuse('limited', 429);
    const text = await request.text();
    let input: { request?: unknown; address?: unknown } | null | undefined;
    try {
      if (text.length <= 16_384) input = JSON.parse(text) as typeof input;
    } catch {
      // Refused below.
    }
    if (typeof input?.request !== 'string' || typeof input.address !== 'string')
      return refuse('invalid');
    const wanted = readRequest(new URLSearchParams(input.request));
    if (!wanted) return refuse('expired');
    const address = readAddress(input.address, isLocal);
    if ('problem' in address) return refuse(address.problem);
    const server = address.origin;
    // It would ask itself for ever.
    if (server === origin) return refuse('other');
    try {
      const { approvalPage } = await findServer(ask, server);
      const client = await introduce(ask, server, CLIENT_NAME, callback);
      const [key, verifier] = [random(), random()];
      const visit: Visit = { ...wanted, key, server, client, verifier };
      const cookie = await sealer.seal('visit', visit, Date.now() + VISIT);
      if (cookie.length > 3900) return refuse('invalid');
      const to = new URL(approvalPage);
      to.search = new URLSearchParams({
        response_type: 'code',
        client_id: client,
        redirect_uri: callback,
        code_challenge: await sha256(verifier),
        code_challenge_method: 'S256',
        state: key,
        resource: `${server}/mcp`,
        scope: SCOPE,
      }).toString();
      return json({ to: to.href }, 200, {
        'Set-Cookie': `${cookieName(key)}=${cookie}; Path=/; Max-Age=${VISIT / 1000}; Secure; HttpOnly; SameSite=Lax`,
      });
    } catch (error) {
      if (error instanceof ServerFailure) return refuse(error.problem, 422);
      throw error;
    }
  }

  /** The server sends the person back here, with a code or a no. */
  async function comeBack(request: Request, params: URLSearchParams) {
    const fields = fieldsOf(params) ?? {};
    const key = fields.state ?? '';
    if (!/^[\w-]{43}$/.test(key)) return showPage('expired');
    // Only the browser that typed the address has this cookie. Whoever was sent here by someone else
    // has none, and does not give their data to the chat of a stranger.
    const name = cookieName(key);
    const visit = await sealer.open<Visit>('visit', cookieOf(request, name));
    if (visit?.key !== key || fields.iss !== visit.server) return showPage('expired');
    const forget = { 'Set-Cookie': `${name}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax` };
    const { code } = fields;
    if (!code || code.length > 1000) return go(answerTo(visit, { error: 'access_denied' }), forget);
    const { server, client, verifier, redirect, challenge: wanted } = visit;
    const sealed: Code = { server, client, verifier, redirect, code, challenge: wanted };
    return go(
      answerTo(visit, { code: await sealer.seal('code', sealed, Date.now() + CODE) }),
      forget,
    );
  }

  async function giveTokens(server: string, client: string, tokens: Tokens) {
    const now = Date.now();
    const access: Access = { server, token: tokens.access };
    const refresh: Refresh = { server, client, token: tokens.refresh };
    return json(
      {
        access_token: await sealer.seal('access', access, now + tokens.seconds * 1000),
        token_type: 'Bearer',
        expires_in: tokens.seconds,
        refresh_token: await sealer.seal('refresh', refresh, now + REFRESH),
        scope: SCOPE,
      },
      200,
      { Pragma: 'no-cache' },
    );
  }

  const readForm = async (request: Request) => {
    const kind = request.headers.get('Content-Type')?.split(';')[0]?.trim();
    if (kind !== 'application/x-www-form-urlencoded') return;
    const text = await request.text();
    return text.length <= 32_768 ? fieldsOf(new URLSearchParams(text)) : undefined;
  };

  async function token(request: Request) {
    const fields = await readForm(request);
    if (!fields) return json({ error: 'invalid_request' }, 400);
    if (fields.client_id !== CLIENT) return json({ error: 'invalid_client' }, 401);
    if (fields.resource !== undefined && fields.resource !== resource)
      return json({ error: 'invalid_target' }, 400);
    const invalid = () => json({ error: 'invalid_grant' }, 400);
    try {
      if (fields.grant_type === 'authorization_code') {
        const given = await sealer.open<Code>('code', fields.code);
        if (
          !given ||
          given.redirect !== fields.redirect_uri ||
          !/^[\w.~-]{43,128}$/.test(fields.code_verifier ?? '') ||
          (await sha256(fields.code_verifier ?? '')) !== given.challenge
        )
          return invalid();
        const { server, client, code, verifier } = given;
        // The server takes a code once, so a second use of ours fails there and ends the connection.
        const tokens = await askTokens(ask, server, {
          grant_type: 'authorization_code',
          code,
          client_id: client,
          redirect_uri: callback,
          code_verifier: verifier,
        });
        return tokens ? await giveTokens(server, client, tokens) : invalid();
      }
      if (fields.grant_type === 'refresh_token') {
        const given = await sealer.open<Refresh>('refresh', fields.refresh_token);
        if (!given) return invalid();
        const { server, client } = given;
        const tokens = await askTokens(ask, server, {
          grant_type: 'refresh_token',
          refresh_token: given.token,
          client_id: client,
        });
        return tokens ? await giveTokens(server, client, tokens) : invalid();
      }
      return json({ error: 'unsupported_grant_type' }, 400);
    } catch (error) {
      // A server that sleeps must not cost the connection, so this says that it may work later.
      if (error instanceof ServerFailure) return json({ error: 'temporarily_unavailable' }, 503);
      throw error;
    }
  }

  async function revoke(request: Request) {
    const text = (await readForm(request))?.token;
    if (!text) return json({ error: 'invalid_request' }, 400);
    const given =
      (await sealer.open<Access>('refresh', text)) ?? (await sealer.open<Access>('access', text));
    try {
      if (given) await endTokens(ask, given.server, given.token);
    } catch (error) {
      if (error instanceof ServerFailure) return json({ error: 'temporarily_unavailable' }, 503);
      throw error;
    }
    return new Response(null, { headers: HEADERS });
  }

  async function mcp(request: Request) {
    const signIn = () => json({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': challenge });
    const [, bearer] = /^Bearer (\S+)$/i.exec(request.headers.get('Authorization') ?? '') ?? [];
    const access = await sealer.open<Access>('access', bearer);
    if (!access) return signIn();
    if (request.method !== 'POST')
      return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });

    if (Number(request.headers.get('Content-Length')) > LARGEST_CALL)
      return json({ error: 'too_large' }, 413);
    const text = await request.text();
    if (text.length > LARGEST_CALL) return json({ error: 'too_large' }, 413);
    type Call = { id?: string | number; method?: unknown; params?: { name?: unknown } };
    let call: Call;
    try {
      call = JSON.parse(text) as Call;
      if (!call || typeof call !== 'object' || Array.isArray(call)) throw Error();
    } catch {
      return json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
        400,
      );
    }
    const id = call.id ?? null;
    const isTool = call.method === 'tools/call';
    const { name } = call.params ?? {};
    if (isTool && !(typeof name === 'string' && TOOLS.has(name)))
      return json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } });

    const { server, token } = access;
    /** ChatGPT reads this aloud, so it says what the person can do. */
    const away = () => {
      const message = `The Tupa server at ${new URL(server).host} did not answer. It may be off or offline. Nothing was read or saved. Ask the user to check it and try again.`;
      return isTool
        ? json({
            jsonrpc: '2.0',
            id,
            result: { isError: true, content: [{ type: 'text', text: message }] },
          })
        : json({ jsonrpc: '2.0', id, error: { code: -32000, message } }, 502);
    };
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: request.headers.get('Accept') ?? 'application/json, text/event-stream',
    };
    for (const [key, value] of request.headers) if (key.startsWith('mcp-')) headers[key] = value;
    let answer: Response;
    try {
      answer = await ask(`${server}/mcp`, {
        method: 'POST',
        headers,
        body: text,
        redirect: 'manual',
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      return away();
    }
    if (answer.status === 401) {
      await answer.body?.cancel();
      return signIn();
    }
    // Nothing but the protocol goes on, so no page of a stranger is ever shown at this address.
    const type = answer.headers.get('Content-Type')?.split(';')[0]?.trim() ?? '';
    const speaks = ['application/json', 'text/event-stream'].includes(type);
    if (
      answer.status >= 500 ||
      (answer.status >= 300 && answer.status < 400) ||
      (answer.status === 200 && !speaks)
    ) {
      await answer.body?.cancel();
      return away();
    }
    return new Response(answer.body, {
      status: answer.status,
      headers: { ...HEADERS, ...(speaks && { 'Content-Type': type }) },
    });
  }

  return async function handle(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const { method } = request;
    if (pathname === `${BASE}/mcp`) return mcp(request);
    if (method === 'POST') {
      if (pathname === `${BASE}/start`) return start(request);
      if (pathname === `${BASE}/token`) return token(request);
      if (pathname === `${BASE}/revoke`) return revoke(request);
    }
    if (method === 'GET') {
      switch (pathname) {
        case `/.well-known/oauth-protected-resource${BASE}/mcp`:
          return json({
            resource,
            authorization_servers: [issuer],
            scopes_supported: [SCOPE],
            bearer_methods_supported: ['header'],
            resource_name: 'Tupa',
            resource_documentation: 'https://tupa.one/docs/ai',
          });
        // The first is the address that the standard names, the second the one that some look at.
        case `/.well-known/oauth-authorization-server${BASE}`:
        case `${BASE}/.well-known/oauth-authorization-server`:
          return json({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            revocation_endpoint: `${issuer}/revoke`,
            scopes_supported: [SCOPE],
            response_types_supported: ['code'],
            response_modes_supported: ['query'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            token_endpoint_auth_methods_supported: ['none'],
            revocation_endpoint_auth_methods_supported: ['none'],
            code_challenge_methods_supported: ['S256'],
            authorization_response_iss_parameter_supported: true,
          });
        case `${BASE}/`:
          return showPage('none');
        case `${BASE}/authorize`:
          return showPage(readRequest(searchParams) ? 'ready' : 'invalid');
        case `${BASE}/cancel`: {
          const wanted = readRequest(searchParams);
          return wanted ? go(answerTo(wanted, { error: 'access_denied' })) : showPage('invalid');
        }
        case `${BASE}/callback`:
          return comeBack(request, searchParams);
      }
    }
    return json({ error: 'not_found' }, 404);
  };
}
