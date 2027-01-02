import { appPrincipal, appRoutes } from '../apps/access';
import { connectionRoutes, signInChallenge } from '../apps/connections';
import { bindingProof } from '../projections/access';
import { projectionReader } from '../projections/reader';
import { storedGrant } from '@tupa/schemas/evidence';
import { memoryRoutes } from '../memory/routes';
import { sharingRoutes, guestPrincipal } from '../sharing/routes';
import { joinPreviewRoute, memberPrincipal, memberRoutes, recheckShared } from '../sharing/members';
import { openapi } from './openapi';
import { Hono, type HonoRequest } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { matchedRoutes } from 'hono/route';
import { z } from 'zod';
import { Failure, requireThat, type Platform } from '../core/platform';
import { keepServerProblem } from '../core/problems';
import { recordRoutes } from '../records/routes';
import { syncRoutes } from '../records/sync';
import { zoneRoutes } from '../sharing/zones';
import { aiRoutes } from '../ai/routes';
import { assistantRoutes } from '../assistant/routes';
import { storageUsageRoutes } from '../assets/usage';
import { evidenceAccess, recordAccess } from '../auth/access-audit';
import { proposalSubmission } from '../auth/proposals';
import { authRoutes, authenticate } from '../auth/routes';
import { copyRoutes, runnerRoutes } from '../assets/copies';
import { assetRoutes } from '../assets/routes';
import { changeSetRoutes } from '../tools/routes';
import { mcpRoutes } from '../mcp/routes';
import { worldRoutes } from '../world/routes';
import type { CloudApp } from './types';

export function createApp(platform: Platform) {
  const app: CloudApp = new Hono();
  // Requests that an MCP tool makes in process. A network caller cannot create
  // one, because membership is by object identity.
  const internal = new WeakSet<Request>();
  const challenge = signInChallenge(platform);
  app.onError((e, c) => {
    if (challenge && e instanceof Failure && e.status === 401 && c.req.path === '/mcp')
      c.header('WWW-Authenticate', challenge);
    if (c.req.raw.signal.aborted && e.name === 'AbortError')
      return new Response(null, { status: 499 });
    if (e instanceof Failure) return c.json({ error: e.message }, e.status as 400);
    if (e instanceof HTTPException) return c.json({ error: 'http_error' }, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return c.json({ error: 'invalid_request' }, 400);
    // Adapter messages and custom error names may quote private values.
    const storage = /^(D1_ERROR|Network connection lost)/.exec(e.message)?.[1];
    console.error(JSON.stringify({ event: 'request_failed', method: c.req.method, storage }));
    // The pattern of the route, because the address itself may name something of a person.
    const route = matchedRoutes(c).findLast(({ path }) => !path.endsWith('*'))?.path;
    const written = keepServerProblem(platform, e, `${c.req.method} ${route ?? 'unknown'}`);
    try {
      c.executionCtx.waitUntil(written);
    } catch {
      // Outside of a Worker nothing has to be kept alive for it.
    }
    return c.json({ error: 'internal_error' }, 500);
  });
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  const limited = bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: 'request_too_large' }, 413),
  });
  app.use('*', (c, next) =>
    c.req.method === 'PUT' && c.req.path.startsWith('/v1/assets/') ? next() : limited(c, next),
  );
  app.get('/health', (c) => c.json({ service: 'tupa-cloud', version: 1 }));
  let spec: string | undefined;
  app.get('/openapi.json', (c) =>
    c.body((spec ??= JSON.stringify(openapi(app))), 200, { 'Content-Type': 'application/json' }),
  );
  runnerRoutes(app, platform);
  authRoutes(app, platform);
  connectionRoutes(app, platform);
  proposalSubmission(app, platform);
  sharingRoutes(app, platform);
  joinPreviewRoute(app, platform);
  projectionReader(app, platform.db);
  bindingProof(app, platform);
  /** A session reaches its own zones first, then those it was invited to. */
  const signedIn = async (token: string, request: HonoRequest) => {
    const zone = request.header('x-zone-id');
    try {
      return await authenticate(platform, token, zone);
    } catch (error) {
      if (!zone || !(error instanceof Failure) || error.message !== 'zone_not_found') throw error;
      const member = await memberPrincipal(platform, token, zone, request.method, request.path);
      if (!member) throw error;
      return member;
    }
  };
  app.use('*', async (c, next) => {
    if (c.req.path.startsWith('/download/')) return next();
    const auth = c.req.header('authorization')?.match(/^Bearer (\S+)$/i);
    requireThat(auth?.[1], 401, 'unauthorized');
    const p = auth[1].startsWith('guest_')
      ? await guestPrincipal(platform, auth[1], c.req.header('x-zone-id'), c.req.method, c.req.path)
      : auth[1].startsWith('app_')
        ? await appPrincipal(
            platform,
            auth[1],
            c.req.header('x-zone-id'),
            c.req.method,
            c.req.path,
            internal.has(c.req.raw),
          )
        : await signedIn(auth[1], c.req);
    if (p.scope === 'evidence') {
      requireThat(p.appGrant, 403, 'app_forbidden');
      const grant = storedGrant.parse(JSON.parse(p.appGrant));
      const mcp = c.req.path === '/mcp';
      const authorized =
        grant.zoneId === p.zoneId &&
        p.zone === p.zoneId &&
        ((c.req.method === 'GET' && c.req.path === '/v1/memory/evidence') ||
          (grant.allowMcp && c.req.method === 'POST' && mcp));
      if (!authorized) {
        await recordAccess(platform.db, evidenceAccess(p, grant, mcp ? 'mcp' : 'http'), 'denied');
        throw new Failure(403, 'app_forbidden');
      }
      c.set('evidenceGrant', grant);
    } else if (
      !p.app &&
      c.req.method !== 'GET' &&
      c.req.method !== 'HEAD' &&
      c.req.path !== '/mcp' &&
      !(c.req.method === 'POST' && /^\/v1\/memory\/(search|context)$/.test(c.req.path))
    )
      requireThat(p.scope === 'session' || p.scope === 'write', 403, 'read_only');
    c.set('principal', p);
    await next();
    if (p.guest && c.res.ok) {
      try {
        await recheckShared(platform, p);
      } catch (error) {
        await c.res.body?.cancel().catch(() => {});
        for (const key of ['Content-Length', 'Content-Range', 'Content-Disposition', 'ETag'])
          c.res.headers.delete(key);
        throw error;
      }
    }
  });
  appRoutes(app, platform);
  storageUsageRoutes(app, platform);
  zoneRoutes(app, platform);
  memberRoutes(app, platform);
  recordRoutes(app, platform);
  syncRoutes(app, platform);
  aiRoutes(app, platform);
  assistantRoutes(app, platform);
  memoryRoutes(app, platform);
  copyRoutes(app, platform);
  assetRoutes(app, platform);
  worldRoutes(app, platform);
  changeSetRoutes(app, platform);
  mcpRoutes(app, platform, (path, init) => {
    const request = new Request(new URL(path, 'http://internal'), init);
    internal.add(request);
    return app.fetch(request);
  });
  return app;
}
