import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { appCredential, type AppTools } from '@tupa/schemas/apps';
import {
  clientName,
  connectionApproval,
  connectionChange,
  connectionPreviewInput,
  isLoopback,
  redirectUri,
  type ConnectionRequest,
} from '@tupa/schemas/connections';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import { appToolSets } from '../tools';
import { audit, rateLimit, recheckPrincipal } from '../auth/credentials';
import { bytes, day, digest, id, random, requireThat, type Platform } from '../core/platform';

const codeLifetime = 2 * 60 * 1000;
const accessLifetime = 60 * 60 * 1000;
// A client may send the same refresh twice after losing a response. Later
// reuse means that two parties hold the token, so the connection ends.
const refreshGrace = 60 * 1000;
// A stolen token that is older than this is still refused. It only no longer ends the connection.
const reuseMemory = 90 * day;
// A connection without an end is one that nobody will live to see end.
const untilEnded = 100 * 365;
const scope = 'mcp';

function addresses(platform: Platform) {
  const { origin, connectPage } = platform;
  if (!origin || !connectPage) return;
  const page = URL.parse(connectPage);
  if (
    !page ||
    page.href !== connectPage ||
    page.search ||
    page.hash ||
    page.username ||
    (page.protocol !== 'https:' && !isLoopback(connectPage))
  )
    throw Error('TUPA_CONNECT_PAGE must be an HTTPS URL without a query.');
  return { origin, page: connectPage, resource: origin + '/mcp' };
}

/** Tells an MCP client where to sign in. Undefined while OAuth is disabled. */
export function signInChallenge(platform: Platform) {
  const at = addresses(platform);
  return (
    at &&
    `Bearer resource_metadata="${at.origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`
  );
}

const base64url = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

// Registration is open to anyone, so the server has nothing to remember about a
// client. The ID itself carries the registered name and addresses. This avoids
// both an unauthenticated write and fetching a URL chosen by a stranger.
const registration = z.strictObject({ n: clientName, r: z.array(redirectUri).min(1).max(8) });
type Registration = z.output<typeof registration>;
const encodeClient = (client: Registration) => 'tupa_' + base64url(bytes(JSON.stringify(client)));
function decodeClient(clientId: string): Registration {
  try {
    const encoded = /^tupa_([\w-]+)$/.exec(clientId)?.[1] ?? '';
    const raw = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    const client = registration.parse(
      JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))),
    );
    // One client has exactly one ID.
    if (encodeClient(client) === clientId) return client;
  } catch {
    /* Report every malformed ID alike. */
  }
  requireThat(false, 400, 'invalid_client');
}

// A native client listens on a new port each time. RFC 8252 section 7.3.
function sameRedirect(registered: string, requested: string) {
  if (registered === requested) return true;
  if (!isLoopback(registered) || !isLoopback(requested)) return false;
  const [a, b] = [new URL(registered), new URL(requested)];
  a.port = b.port = '';
  return a.href === b.href;
}

function redirect(request: ConnectionRequest, issuer: string, values: Record<string, string>) {
  const url = new URL(request.redirect_uri);
  for (const [name, value] of Object.entries(values)) url.searchParams.set(name, value);
  if (request.state !== undefined) url.searchParams.set('state', request.state);
  url.searchParams.set('iss', issuer);
  return url.href;
}

// chatgpt.com becomes ai-client.com.chatgpt. The prefix keeps these IDs apart
// from apps that the owner installed.
function appIdFor(uri: string) {
  const labels = isLoopback(uri) ? ['local'] : new URL(uri).hostname.split('.').reverse();
  const safe = labels.map((label) =>
    /^[a-z][a-z0-9_-]*$/.test(label) ? label : 'x' + label.replace(/[^a-z0-9_-]/g, '_'),
  );
  return appCredential.shape.appId.parse(
    ['ai-client', ...safe].join('.').slice(0, 128).replace(/\.$/, ''),
  );
}

function check(at: { resource: string }, request: ConnectionRequest) {
  const { client_id: clientId, redirect_uri: uri, resource } = request;
  const client = decodeClient(clientId);
  requireThat(
    client.r.some((registered) => sameRedirect(registered, uri)),
    400,
    'invalid_redirect_uri',
  );
  requireThat(resource === undefined || resource === at.resource, 400, 'invalid_target');
  const redirectHost = new URL(uri).host;
  return { clientId, redirectHost, clientName: client.n || redirectHost };
}

const knownApps = (apps: AppTools) =>
  requireThat(
    apps.every(({ app }) => appToolSets.some((set) => set.app === app)),
    400,
    'unknown_app',
  );

/** Mounted under the login-session-only account router. */
export function connectionApprovals(me: CloudApp, platform: Platform) {
  const { db } = platform;

  // Every connection of this client changes at once, as ending it ends them all. An app that the
  // owner installed keeps what its credential says.
  me.put('/connections/:appId', async (c) => {
    const p = c.get('principal');
    const appId = appCredential.shape.appId.parse(c.req.param('appId'));
    const { access, apps, allowMemory } = connectionChange.parse(await json(c));
    knownApps(apps);
    await rateLimit(platform, 'connection', p.user, 60);
    const now = Date.now();
    const theirs = ` FROM sessions WHERE scope='app' AND user=? AND until_ms>?
      AND json_extract(app_access,'$.appId')=?
      AND json_extract(app_access,'$.connection.clientId') IS NOT NULL
      AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON u.id=a.user
        WHERE a.token=? AND a.scope='session' AND min(a.expires,a.until_ms)>? AND u.deleting=0)`;
    const args = [p.user, now, appId, p.token, now];
    const [found] = await db.all('SELECT 1' + theirs + ' LIMIT 1', ...args);
    requireThat(found, 404, 'connection_not_found');
    await db.batch([
      [
        `INSERT INTO audit(user,action,at,device) SELECT user,'app_access_changed',?,device` +
          theirs,
        now,
        ...args,
      ],
      [
        `UPDATE sessions SET app_access=json_set(app_access,
           '$.access',json(?),'$.apps',json(?),'$.allowMemory',json(?))
         WHERE token IN (SELECT token` +
          theirs +
          ')',
        JSON.stringify(access),
        JSON.stringify(apps),
        JSON.stringify(allowMemory),
        ...args,
      ],
    ]);
    await recheckPrincipal(platform, p);
    return c.body(null, 204);
  });

  const at = addresses(platform);
  if (!at) return;

  me.post('/connections/preview', async (c) => {
    const { request } = connectionPreviewInput.parse(await json(c));
    const { clientName, redirectHost } = check(at, request);
    return c.json({
      version: 1,
      appId: appIdFor(request.redirect_uri),
      clientName,
      redirectHost,
      local: isLoopback(request.redirect_uri),
      denyUrl: redirect(request, at.origin, { error: 'access_denied' }),
    });
  });

  me.post('/connections', async (c) => {
    const p = c.get('principal');
    const { request, zoneId, access, apps, allowMemory, expiresInDays } = connectionApproval.parse(
      await json(c),
    );
    knownApps(apps);
    const connection = check(at, request);
    await rateLimit(platform, 'connection', p.user, 60);
    const now = Date.now();
    const credential = appCredential.parse({
      id: id(),
      appId: appIdFor(request.redirect_uri),
      zoneId,
      types: [],
      access,
      ...(apps.length ? { apps } : {}),
      allowMemory,
      allowMcp: true,
      connection,
      createdAt: now,
      expiresAt: now + (expiresInDays ?? untilEnded) * day,
    });
    const code = random();
    const saved = await db.run(
      `INSERT INTO connection_tokens(hash,user,kind,credential,grant_json,expires)
       SELECT ?,?,'code',?,?,? FROM zones z WHERE z.id=? AND z.space=? AND EXISTS(
         SELECT 1 FROM sessions a JOIN users u ON u.id=a.user
         WHERE a.token=? AND a.scope='session' AND min(a.expires,a.until_ms)>? AND u.deleting=0)`,
      await digest(code),
      p.user,
      credential.id,
      JSON.stringify({
        credential,
        redirect: request.redirect_uri,
        challenge: request.code_challenge,
      }),
      now + codeLifetime,
      zoneId,
      p.space,
      p.token,
      now,
    );
    await recheckPrincipal(platform, p);
    requireThat(saved, 404, 'zone_not_found');
    await db.run(
      'DELETE FROM connection_tokens WHERE hash IN (SELECT hash FROM connection_tokens WHERE expires<=? LIMIT 32)',
      now,
    );
    const redirectUrl = redirect(request, at.origin, { code });
    return c.json({ version: 1, id: credential.id, redirectUrl }, 201);
  });
}

const storedCode = z.strictObject({
  credential: appCredential,
  redirect: z.string(),
  challenge: z.string(),
});
const secret = z.string().regex(/^[0-9a-f]{64}$/);
const accessToken = z.string().regex(/^app_[0-9a-f]{64}$/);
const refreshToken = z.string().regex(/^apr_[0-9a-f]{64}$/);

async function form(c: Context) {
  requireThat(
    c.req.header('content-type')?.split(';')[0]?.trim() === 'application/x-www-form-urlencoded',
    400,
    'invalid_request',
  );
  const values = [...new URLSearchParams(await c.req.text())];
  const fields = Object.fromEntries(values);
  requireThat(Object.keys(fields).length === values.length);
  return fields;
}

export function connectionRoutes(app: CloudApp, platform: Platform) {
  const at = addresses(platform);
  if (!at) return;
  const { db } = platform;
  const { origin, page, resource } = at;

  for (const suffix of ['', '/mcp'])
    app.get('/.well-known/oauth-protected-resource' + suffix, (c) =>
      c.json({
        resource,
        authorization_servers: [origin],
        scopes_supported: [scope],
        bearer_methods_supported: ['header'],
        resource_name: 'Tupa',
      }),
    );
  app.get('/.well-known/oauth-authorization-server', (c) =>
    c.json({
      issuer: origin,
      authorization_endpoint: page,
      token_endpoint: origin + '/oauth/token',
      registration_endpoint: origin + '/oauth/register',
      revocation_endpoint: origin + '/oauth/revoke',
      scopes_supported: [scope],
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    }),
  );

  app.use(
    '/oauth/*',
    bodyLimit({
      maxSize: 32 * 1024,
      onError: (c) => c.json({ error: 'invalid_request' }, 413),
    }),
  );
  app.post('/oauth/register', async (c) => {
    const input = z
      .object({ client_name: clientName.default(''), redirect_uris: z.unknown() })
      .parse(await json(c));
    const uris = registration.shape.r.safeParse(input.redirect_uris);
    requireThat(uris.success, 400, 'invalid_redirect_uri');
    return c.json(
      {
        client_id: encodeClient({ n: input.client_name, r: uris.data }),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        ...(input.client_name ? { client_name: input.client_name } : {}),
        redirect_uris: uris.data,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope,
      },
      201,
    );
  });

  async function revoke(user: string, credential: string) {
    const removed = await db.run(
      "DELETE FROM sessions WHERE scope='app' AND user=? AND device=?",
      user,
      credential,
    );
    if (removed) await audit(platform, user, 'app_access_revoked', credential);
  }
  async function issue(expiresAt: number, now: number) {
    const [access, refresh] = ['app_' + random(), 'apr_' + random()];
    const expires = Math.min(now + accessLifetime, expiresAt);
    return {
      hashes: [await digest(access), await digest(refresh), expires] as const,
      body: {
        access_token: access,
        token_type: 'Bearer',
        expires_in: Math.floor((expires - now) / 1000),
        refresh_token: refresh,
        scope,
      },
    };
  }

  async function exchangeCode(fields: Record<string, string>) {
    const input = z
      .object({
        code: z.string(),
        client_id: z.string(),
        code_verifier: z.string().regex(/^[\w.~-]{43,128}$/),
        redirect_uri: z.string().optional(),
      })
      .parse(fields);
    requireThat(secret.safeParse(input.code).success, 400, 'invalid_grant');
    const hash = await digest(input.code);
    const now = Date.now();
    const [row] = await db.all<{ user: string; credential: string; grant: string; used: number }>(
      `SELECT user,credential,grant_json AS "grant",used FROM connection_tokens
       WHERE hash=? AND kind='code' AND expires>?`,
      hash,
      now,
    );
    requireThat(row, 400, 'invalid_grant');
    const { credential, redirect, challenge } = storedCode.parse(JSON.parse(row.grant));
    const verifier = new Uint8Array(
      await crypto.subtle.digest('SHA-256', bytes(input.code_verifier)),
    );
    requireThat(
      credential.connection?.clientId === input.client_id &&
        (input.redirect_uri === undefined || input.redirect_uri === redirect) &&
        base64url(verifier) === challenge,
      400,
      'invalid_grant',
    );
    const claimed =
      row.used === null &&
      (await db.run(
        'UPDATE connection_tokens SET used=? WHERE hash=? AND used IS NULL AND expires>?',
        now,
        hash,
        now,
      ));
    if (!claimed) {
      // Deleting the code also stops an exchange that has claimed it but has
      // not created its session yet.
      await db.run('DELETE FROM connection_tokens WHERE hash=?', hash);
      await revoke(row.user, row.credential);
      requireThat(false, 400, 'invalid_grant');
    }
    const { hashes, body } = await issue(credential.expiresAt, now);
    const [access, refresh, expires] = hashes;
    const created = await db.run(
      `INSERT INTO sessions(token,refresh,user,device,expires,until_ms,scope,zone,created,app_access)
       SELECT ?,?,u.id,?,?,?,'app',z.id,?,? FROM connection_tokens t JOIN users u ON u.id=t.user
       JOIN spaces s ON s.owner=u.id JOIN zones z ON z.space=s.id AND z.id=?
       WHERE t.hash=? AND u.deleting=0`,
      access,
      refresh,
      credential.id,
      expires,
      credential.expiresAt,
      now,
      JSON.stringify(credential),
      credential.zoneId,
      hash,
    );
    requireThat(created, 400, 'invalid_grant');
    await audit(platform, row.user, 'app_access_created', credential.id);
    return body;
  }

  async function renew(fields: Record<string, string>) {
    const input = z.object({ refresh_token: z.string(), client_id: z.string() }).parse(fields);
    requireThat(refreshToken.safeParse(input.refresh_token).success, 400, 'invalid_grant');
    const old = await digest(input.refresh_token);
    const now = Date.now();
    const [row] = await db.all<{ until: number; clientId: string | null }>(
      `SELECT until_ms AS until,json_extract(app_access,'$.connection.clientId') AS clientId
       FROM sessions WHERE scope='app' AND refresh=? AND until_ms>?`,
      old,
      now,
    );
    if (!row) {
      const [reused] = await db.all<{ user: string; credential: string }>(
        "SELECT user,credential FROM connection_tokens WHERE hash=? AND kind='refresh' AND used<?",
        old,
        now - refreshGrace,
      );
      if (reused) await revoke(reused.user, reused.credential);
    }
    requireThat(row?.clientId === input.client_id, 400, 'invalid_grant');
    const { hashes, body } = await issue(row.until, now);
    const [access, refresh, expires] = hashes;
    await db.batch([
      [
        `INSERT INTO connection_tokens(hash,user,kind,credential,used,expires)
         SELECT refresh,user,'refresh',device,?,min(until_ms,?) FROM sessions WHERE scope='app' AND refresh=?`,
        now,
        now + reuseMemory,
        old,
      ],
      [
        "UPDATE sessions SET token=?,refresh=?,expires=? WHERE scope='app' AND refresh=?",
        access,
        refresh,
        expires,
        old,
      ],
    ]);
    // Two requests can race with one token. Only the first receives a new pair.
    const [live] = await db.all('SELECT 1 FROM sessions WHERE token=?', access);
    requireThat(live, 400, 'invalid_grant');
    return body;
  }

  app.post('/oauth/token', async (c) => {
    const fields = await form(c);
    requireThat(!fields.resource || fields.resource === resource, 400, 'invalid_target');
    const { grant_type: type } = fields;
    requireThat(type, 400, 'invalid_request');
    requireThat(
      type === 'authorization_code' || type === 'refresh_token',
      400,
      'unsupported_grant_type',
    );
    c.header('Pragma', 'no-cache');
    return c.json(await (type === 'refresh_token' ? renew(fields) : exchangeCode(fields)));
  });

  // Holding a token is enough to end it. Unknown tokens get the same answer.
  app.post('/oauth/revoke', async (c) => {
    const { token } = await form(c);
    requireThat(token);
    if (accessToken.safeParse(token).success || refreshToken.safeParse(token).success) {
      const hash = await digest(token);
      const [row] = await db.all<{ user: string; device: string }>(
        `SELECT user,device FROM sessions WHERE scope='app' AND (token=? OR refresh=?)
         AND json_extract(app_access,'$.connection.clientId') IS NOT NULL`,
        hash,
        hash,
      );
      if (row) await revoke(row.user, row.device);
    }
    return c.body(null, 200);
  });
}
