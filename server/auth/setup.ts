import { sandboxResetInput } from '@tupa/schemas/setup';
import { z } from 'zod';
import { day, digest, equal, random, requireThat, type Platform } from '../core/platform';
import { eraseFiles } from './account';
import { rateLimit, sessionPrincipal } from './credentials';
import { input } from './validation';
import type { CloudApp } from '../api/types';

const ticketLifetime = 10 * 60 * 1000;

export async function cleanupCodes(platform: Platform) {
  await platform.db.run(
    'DELETE FROM codes WHERE hash IN (SELECT hash FROM codes WHERE expires<=? LIMIT 32)',
    Date.now(),
  );
}

async function checkSetupKey(platform: Platform, key: string) {
  requireThat(
    platform.bootstrap && equal(await digest(key), await digest(platform.bootstrap)),
    403,
    'invalid_bootstrap',
  );
}

async function issueTicket(platform: Platform) {
  const ticket = random();
  // A sandbox holds nothing to protect, so its link may wait for the person to have time.
  const expires = Date.now() + (platform.sandbox ? day : ticketLifetime);
  await cleanupCodes(platform);
  requireThat(
    await platform.db.run(
      "INSERT INTO codes(hash,kind,email,expires) SELECT ?,'setup','',? WHERE NOT EXISTS(SELECT 1 FROM installation)",
      await digest(ticket),
      expires,
    ),
    409,
    'already_initialized',
  );
  return { ticket, expires };
}

export function setupRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;

  app.get('/v1/auth/setup', async (c) => {
    const installed = await db.all('SELECT 1 FROM installation');
    return c.json({ open: installed.length === 0, sandbox: platform.sandbox === true });
  });

  app.post('/v1/auth/setup', async (c) => {
    const { bootstrap } = input(
      z.object({ bootstrap: z.string().min(1).max(1024) }),
      await c.req.json(),
    );
    await rateLimit(platform, 'setup', c.req.header('CF-Connecting-IP') ?? 'local', 20);
    await checkSetupKey(platform, bootstrap);
    return c.json(await issueTicket(platform), 201);
  });

  // The route does not exist on a server that holds real data.
  if (!platform.sandbox) return;
  app.post('/v1/auth/sandbox/reset', async (c) => {
    const { bootstrap } = input(sandboxResetInput, await c.req.json().catch(() => null));
    if (bootstrap === undefined) {
      const { admin } = await sessionPrincipal(platform, c.req.header('Authorization'));
      requireThat(admin, 403, 'admin_required');
    } else {
      await rateLimit(platform, 'setup', c.req.header('CF-Connecting-IP') ?? 'local', 20);
      await checkSetupKey(platform, bootstrap);
    }
    // Blocks new writes first. A failed run can be repeated.
    await db.run('UPDATE users SET deleting=1');
    for (const { id } of await db.all<{ id: string }>('SELECT id FROM spaces'))
      await eraseFiles(platform, id);
    await db.batch([
      ['DELETE FROM users'],
      ['DELETE FROM codes'],
      ['DELETE FROM limits'],
      ['DELETE FROM installation'],
    ]);
    return c.json(await issueTicket(platform), 201);
  });
}
