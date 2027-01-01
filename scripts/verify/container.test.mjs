import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';

// The container gets only the files that are named. A script that begins to import one more works
// everywhere else, and without Docker nobody would see it before the push.
void test('the container has every file that its scripts import', () => {
  const copied = readFileSync('Dockerfile', 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('COPY scripts/'))
    .flatMap((line) => line.split(' ').slice(1, -1));
  const allowed = readFileSync('.dockerignore', 'utf8').split('\n');
  assert.ok(copied.includes('scripts/build-web.mjs'));
  assert.ok(copied.includes('scripts/build/web-app.ts'));
  for (const script of copied) {
    assert.ok(allowed.includes(`!${script}`), `.dockerignore keeps ${script} out`);
    const imports = readFileSync(script, 'utf8').matchAll(
      /^(?:import|export)\s[^;]*?['"](\.[^'"]+)['"];/gm,
    );
    for (const [, path] of imports) {
      const file = relative('.', join(dirname(script), path));
      if (!file.startsWith('scripts/')) continue;
      assert.ok(existsSync(file), `${script} imports ${file}, which does not exist`);
      assert.ok(
        copied.includes(file),
        `${script} imports ${file}, which the Dockerfile leaves out`,
      );
    }
  }
});
