import {
  appCredential,
  appMemoryQuery,
  sharedQuery,
  type AppCredential,
  type AppMemoryPage,
} from '@tupa/schemas/apps';
import type { Context } from 'hono';
import type { CloudApp } from '../api/types';
import { audited, recordAccess } from '../auth/access-audit';
import { appTokenPrincipal, rateLimit, recheckPrincipal } from '../auth/credentials';
import {
  Failure,
  requireThat,
  type AppScope,
  type Platform,
  type Principal,
} from '../core/platform';
import { memoryContext } from '../memory/context';
import { searchMemory } from '../memory/search';
import { appView, sharedFields, type AppView } from './view';

const record = '/v1/records/[a-f0-9-]{36}';
const routes: Record<string, RegExp> = {
  GET: new RegExp(
    `^(/v1/app(/shared|/memories)?|/v1/(records|search|timeline)|/v1/sync(/watch)?|${record}(/history)?)$`,
  ),
  POST: new RegExp(`^(/v1/records|/v1/sync|/v1/memory/(search|context)|${record}/restore)$`),
  PATCH: new RegExp(`^${record}$`),
  DELETE: new RegExp(`^${record}$`),
};

function scopeOf(credential: AppCredential): AppScope {
  const whole = (modes: string[]) => [
    ...credential.types,
    ...credential.access.flatMap((entry) =>
      'mode' in entry && modes.includes(entry.mode) ? [entry.type] : [],
    ),
  ];
  return { credential, read: whole(['read', 'write']), write: whole(['write']) };
}

type Source = 'http' | 'mcp';
type Purpose = 'shared' | 'search_memory' | 'list_memories' | 'read_shared_fields';
function access(p: Principal, { appId, id }: AppCredential, purpose: Purpose, source: Source) {
  return { user: p.user, recipient: 'app' as const, appId, grantId: id, purpose, source };
}

// Deny every route that has not been taught to filter by record type. Records
// applies the type list itself, so a listed route cannot forget to do so.
export async function appPrincipal(
  platform: Platform,
  token: string,
  zone: string | undefined,
  method: string,
  path: string,
  internal = false,
): Promise<Principal> {
  const p = await appTokenPrincipal(platform, token, zone);
  requireThat(p.appAccess, 401, 'invalid_token');
  const credential = appCredential.parse(JSON.parse(p.appAccess));
  requireThat(credential.zoneId === p.zoneId, 403, 'zone_forbidden');
  const mcp = path === '/mcp';
  const memory = /^\/v1\/memory\/(search|context)$/.test(path) || path === '/v1/app/memories';
  const attachment =
    credential.assetTypes?.length &&
    !credential.connection &&
    !internal &&
    (method === 'GET' || method === 'PUT') &&
    /^\/v1\/assets\/[a-f0-9]{64}$/.test(path);
  const allowed = mcp
    ? method === 'POST' && credential.allowMcp
    : attachment ||
      (routes[method]?.test(path) &&
        (!memory || credential.allowMemory) &&
        // An OAuth token is issued for the MCP endpoint alone. Its tools may use
        // these routes in process, where the call is already recorded.
        (!credential.connection || internal));
  if (!allowed) {
    await recordAccess(
      platform.db,
      access(p, credential, 'shared', mcp ? 'mcp' : 'http'),
      'denied',
    );
    throw new Failure(403, 'app_forbidden');
  }
  return { ...p, app: scopeOf(credential) };
}

// The three operations below release data beyond an app's own records. Both
// transports share one permission check, one audit event and one final recheck.
export async function readShared(
  platform: Platform,
  p: Principal,
  source: Source,
  input: () => unknown,
) {
  const { db } = platform;
  requireThat(p.app, 403, 'app_credential_required');
  const { credential } = p.app;
  let approved: { type: string; fields: string[] } | undefined;
  return audited(
    db,
    access(p, credential, source === 'mcp' ? 'read_shared_fields' : 'shared', source),
    async () => {
      const { type, after = '', limit = 50 } = sharedQuery.parse(input());
      requireThat(
        credential.access.some((entry) => entry.type === type && 'fields' in entry),
        403,
        'type_forbidden',
      );
      const fields = await sharedFields(db, p, type);
      requireThat(fields, 403, 'type_not_shared');
      approved = { type, fields };
      const rows = await db.all<{ id: string; createdAt: string; payload: string }>(
        `SELECT id,json_extract(doc,'$.createdAt') AS createdAt,json_extract(doc,'$.payload') AS payload
         FROM records WHERE zone=? AND type=? AND deleted=0 AND id>? ORDER BY id LIMIT ?`,
        p.zoneId,
        type,
        after,
        limit + 1,
      );
      return {
        version: 1,
        zoneId: p.zoneId,
        type,
        fields,
        items: rows.slice(0, limit).map(({ id, createdAt, payload }) => {
          const data = JSON.parse(payload) as Record<string, unknown>;
          return {
            id,
            createdAt,
            values: Object.fromEntries(
              fields.filter((name) => Object.hasOwn(data, name)).map((name) => [name, data[name]]),
            ),
          };
        }),
        ...(rows.length > limit ? { next: rows[limit - 1]!.id } : {}),
      };
    },
    async () => {
      requireThat(approved, 403, 'access_changed');
      const now = await sharedFields(db, p, approved.type);
      requireThat(JSON.stringify(now) === JSON.stringify(approved.fields), 403, 'access_changed');
      await recheckPrincipal(platform, p);
    },
  );
}

export const searchAppMemory = (platform: Platform, p: Principal, source: Source, input: unknown) =>
  queryAppMemory(platform, p, source, input, searchMemory);
export const appMemoryContext = (
  platform: Platform,
  p: Principal,
  source: Source,
  input: unknown,
) => queryAppMemory(platform, p, source, input, memoryContext);
async function queryAppMemory<T>(
  platform: Platform,
  p: Principal,
  source: Source,
  input: unknown,
  run: (platform: Platform, p: Principal, input: unknown, view: AppView) => Promise<T>,
) {
  requireThat(p.app?.credential.allowMemory, 403, 'memory_not_allowed');
  const { credential } = p.app;
  await rateLimit(platform, 'memory-search', credential.id, 240);
  const view = await appView(platform.db, p);
  return audited(
    platform.db,
    access(p, credential, 'search_memory', source),
    () => run(platform, p, input, view),
    async () => {
      await recheckPrincipal(platform, p);
      // A model call can outlast a change to what another app shares.
      const now = await appView(platform.db, p);
      requireThat(JSON.stringify(now) === JSON.stringify(view), 403, 'access_changed');
    },
  );
}

// A claim restates its source, so it needs access to the whole source record.
export async function readAppMemories(
  platform: Platform,
  p: Principal,
  source: Source,
  input: () => unknown,
) {
  requireThat(p.app?.credential.allowMemory, 403, 'memory_not_allowed');
  const { credential, read } = p.app;
  let ids: string[] = [];
  return audited(
    platform.db,
    access(p, credential, 'list_memories', source),
    async () => {
      const { after = '', limit = 50 } = appMemoryQuery.parse(input());
      const rows = await platform.db.all<Omit<AppMemoryPage['items'][number], 'origin'>>(
        `SELECT m.id,d.type,m.source AS recordId,m.op AS revision,m.claim,m.quote,m.saved AS savedAt
         FROM memory_rules r JOIN personal_memories m ON m.rule=r.id
         JOIN records d ON d.zone=m.zone AND d.id=m.source AND d.op=m.op AND d.deleted=0
         WHERE r.owner=? AND m.zone=? AND m.state='saved' AND m.id>?
           AND d.type IN (SELECT value FROM json_each(?)) ORDER BY m.id LIMIT ?`,
        p.user,
        p.zoneId,
        after,
        JSON.stringify(read),
        limit + 1,
      );
      ids = rows.slice(0, limit).map(({ id }) => id);
      return {
        version: 1,
        zoneId: p.zoneId,
        items: rows.slice(0, limit).map((row) => ({ ...row, origin: 'ai' })),
        ...(rows.length > limit ? { next: rows[limit - 1]!.id } : {}),
      };
    },
    async () => {
      // A forget, edit or rule revocation may have committed during the audit.
      // Claim IDs are never reused, including after a new rule or re-extraction.
      if (ids.length) {
        const [row] = await platform.db.all<{ n: number }>(
          `SELECT count(*) AS n FROM personal_memories
            WHERE zone=? AND state='saved' AND id IN (SELECT value FROM json_each(?))`,
          p.zoneId,
          JSON.stringify(ids),
        );
        requireThat(row?.n === ids.length, 403, 'access_changed');
      }
      await recheckPrincipal(platform, p);
    },
  );
}

export function appRoutes(app: CloudApp, platform: Platform) {
  const query = (c: Context) => () => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    return c.req.query();
  };
  app.get('/v1/app', (c) => {
    const p = c.get('principal');
    requireThat(p.app, 403, 'app_credential_required');
    return c.json({ version: 1, accountId: p.user, ...p.app.credential });
  });
  app.get('/v1/app/shared', async (c) =>
    c.json(await readShared(platform, c.get('principal'), 'http', query(c))),
  );
  app.get('/v1/app/memories', async (c) =>
    c.json(await readAppMemories(platform, c.get('principal'), 'http', query(c))),
  );
}
