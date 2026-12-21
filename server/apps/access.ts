import { appCredential, sharedQuery, type AppCredential } from '@tupa/schemas/apps';
import type { CloudApp } from '../api/types';
import { audited, recordAccess } from '../auth/access-audit';
import { appTokenPrincipal, recheckPrincipal } from '../auth/credentials';
import {
  Failure,
  requireThat,
  type AppScope,
  type Platform,
  type Principal,
} from '../core/platform';
import { declaredType } from './declarations';

const record = '/v1/records/[a-f0-9-]{36}';
const routes: Record<string, RegExp> = {
  GET: new RegExp(
    `^(/v1/app(/shared)?|/v1/(records|search|timeline)|/v1/sync(/watch)?|${record}(/history)?)$`,
  ),
  POST: new RegExp(`^(/v1/records|/v1/sync|${record}/restore)$`),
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

function access(p: Principal, { appId, id }: AppCredential) {
  return {
    user: p.user,
    recipient: 'app' as const,
    appId,
    grantId: id,
    purpose: 'shared' as const,
    source: 'http' as const,
  };
}

// Deny every route that has not been taught to filter by record type. Records
// applies the type list itself, so a listed route cannot forget to do so.
export async function appPrincipal(
  platform: Platform,
  token: string,
  zone: string | undefined,
  method: string,
  path: string,
): Promise<Principal> {
  const p = await appTokenPrincipal(platform, token, zone);
  requireThat(p.appAccess, 401, 'invalid_token');
  const credential = appCredential.parse(JSON.parse(p.appAccess));
  requireThat(credential.zoneId === p.zoneId, 403, 'zone_forbidden');
  if (!routes[method]?.test(path)) {
    await recordAccess(platform.db, access(p, credential), 'denied');
    throw new Failure(403, 'app_forbidden');
  }
  return { ...p, app: scopeOf(credential) };
}

export function appRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;
  app.get('/v1/app', (c) => {
    const p = c.get('principal');
    requireThat(p.app, 403, 'app_credential_required');
    return c.json({ version: 1, accountId: p.user, ...p.app.credential });
  });

  // Release selected fields of another type. Whatever its owner app no longer
  // shares disappears at once, whichever credential was issued before.
  app.get('/v1/app/shared', async (c) => {
    const p = c.get('principal');
    requireThat(p.app, 403, 'app_credential_required');
    const { credential } = p.app;
    const page = await audited(
      db,
      access(p, credential),
      async () => {
        requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
        const { type, after = '', limit = 50 } = sharedQuery.parse(c.req.query());
        const granted = credential.access.find((entry) => entry.type === type);
        requireThat(granted && 'fields' in granted, 403, 'type_forbidden');
        const shares = type.startsWith('tupa.')
          ? granted.fields
          : ((await declaredType(db, p.zoneId, type))?.shares ?? []);
        const fields = granted.fields.filter((name) => shares.includes(name));
        requireThat(fields.length, 403, 'type_not_shared');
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
                fields
                  .filter((name) => Object.hasOwn(data, name))
                  .map((name) => [name, data[name]]),
              ),
            };
          }),
          ...(rows.length > limit ? { next: rows[limit - 1]!.id } : {}),
        };
      },
      () => recheckPrincipal(platform, p),
    );
    return c.json(page);
  });
}
