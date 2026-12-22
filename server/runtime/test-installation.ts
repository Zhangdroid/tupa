import { afterEach, expect } from 'vite-plus/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TupaClient } from '@tupa/sdk';
import { localFiles, sqliteDatabase } from '../storage/local';
import { createApp } from '../api/app';
import { services, type Extensions } from '../core/extensions';
import type { MemoryEnv } from '../memory/engine';
import type { ModelEnv } from '../ai/config';
import type { WorldEnv } from '../world/config';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});
export async function fixture(
  extension: Extensions = { version: 1 },
  env: MemoryEnv & ModelEnv & WorldEnv = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'tupa-memory-'));
  const store = services(
    { TUPA_TIME_ZONE: 'America/Los_Angeles', ...env },
    {
      metadata: () =>
        sqliteDatabase(root, fileURLToPath(new URL('../storage/migrations', import.meta.url))),
      objects: () => localFiles(root),
    },
    extension,
  );
  cleanups.push(() => {
    store.close();
    rmSync(root, { force: true, recursive: true });
  });
  const platform = {
    ...store,
    origin: 'https://example.test',
    registration: 'open' as const,
    passwordIterations: 100000,
    pepper: 'fixture',
  };
  const app = createApp(platform);
  const transport: typeof fetch = async (url, init) =>
    app.request(url instanceof URL ? url.href : url, init);
  const client = new TupaClient(platform.origin, undefined, transport);
  await client.register('owner@example.test', 'only a disposable fixture');
  const post = async (path: string, body: unknown, token = client.credentials.accessToken) => {
    const result = await app.request('/v1/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    expect(result.status).toBeLessThan(300);
    return result.json() as Promise<{ token: string; id: string; items: { id: string }[] }>;
  };
  return { platform, client, post, app, transport };
}
