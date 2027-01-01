import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

for (const crash of [false, true]) {
  await test(`a flow releases its server after ${crash ? 'a failed sign-in' : 'a normal close'}`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), 'flow-owner-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, 'dist/web'), { recursive: true });
    // Only the bootstrap health probe is needed. No local installation or browser.
    writeFileSync(
      join(cwd, 'dist/server.mjs'),
      `
      import { createServer } from 'node:http';
      const server = createServer((_, response) => response.end('stub'));
      server.listen(+process.env.PORT, '127.0.0.1');
      setTimeout(() => server.close(), 8000).unref();
    `,
    );
    const module = new URL('./serve.mjs', import.meta.url).href;
    const runner = `
      import { startServer } from ${JSON.stringify(module)};
      const server = await startServer({ name: '' });
      console.log(server.origin);
      ${crash ? "throw Error('sign-in failed');" : 'server.close();'}
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', runner], {
      cwd,
      timeout: 15000,
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: cwd, TEMP: cwd, TMP: cwd },
    });
    assert.equal(result.status, crash ? 1 : 0, result.stderr);
    if (crash) assert.match(result.stderr, /sign-in failed/);
    const origin = result.stdout.trim();
    assert.match(origin, /^http:\/\/localhost:\d+$/);
    const alive = () =>
      fetch(origin, { signal: AbortSignal.timeout(500) })
        .then((response) => response.text())
        .then((text) => text === 'stub')
        .catch(() => false);
    for (let i = 0; i < 40 && (await alive()); i++) await wait(50);
    assert.equal(await alive(), false);
    assert.deepEqual(
      readdirSync(cwd).filter((name) => name.startsWith('tupa-flow-')),
      [],
    );
  });
}
