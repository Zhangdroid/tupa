import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { webChecks } from './web.mjs';

void test('an old web build or a successful response from Home cannot pass for Note', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-web-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(
    join(folder, 'web-apps.json'),
    JSON.stringify({ version: 'new', apps: ['home', 'note'] }),
  );
  const [, home, note] = webChecks(join(folder, 'index.html'));
  assert.equal(note[0], '/note/');
  assert.ok(!home[2].includes(note[2]));
  assert.ok(!note[2].replace('new', 'old').includes(note[2]));
});
