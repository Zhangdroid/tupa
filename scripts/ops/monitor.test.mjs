import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, utimes, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { monitor } from './monitor.mjs';

const cli = fileURLToPath(new URL('../tupa.mjs', import.meta.url));
const secret = 'private-monitor-value';
function check(code, ...args) {
  const r = spawnSync(process.execPath, [cli, 'monitor', ...args], { encoding: 'utf8' });
  assert.equal(r.status, code, r.stdout);
  assert.ok(![r.stdout, r.stderr].join('').includes(secret));
  return JSON.parse(r.stdout);
}
await test('combines independent volume and freshness signals without exposing paths', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), secret));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const args = [
    '--latest-archive',
    dir,
    '--max-age-hours',
    '12',
    '--volume',
    dir,
    '--min-free-mib',
  ];
  assert.deepEqual(check(1, ...args, '0').checks[0].issues, ['no_snapshot']);
  await mkdir(join(dir, 'a'));
  const manifest = join(dir, 'a', 'manifest.json');
  await writeFile(manifest, '{}');
  const now = Date.now() / 1000 - 2;
  await utimes(manifest, now, now);
  assert.equal(check(0, ...args, '0').ok, true);
  await utimes(manifest, 1, 1);
  assert.deepEqual(
    check(1, ...args, '8000000000').checks.map((x) => x.issues),
    [['stale_snapshot'], ['low_space']],
  );
  assert.equal(check(1, '--data', dir, '--max-pending', '0').ok, false);
});
await test('rejects missing thresholds, ambiguous targets and credential-bearing URLs', () => {
  for (const args of [
    ['--max-pending', '1'],
    ['--volume', secret],
    ['--volume', secret, '--min-free-mib', '-1'],
    ['--origin', 'https://' + secret + '@example.org'],
    ['--data', secret, '--data', secret],
  ])
    check(2, ...args);
});
await test('probes health once and discards private error bodies', async (t) => {
  let healthy = true;
  const server = createServer((req, res) => {
    assert.equal(req.url, '/health');
    assert.equal(req.headers.authorization, undefined);
    res.end(healthy ? JSON.stringify({ service: 'tupa-cloud', version: 1 }) : secret);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const args = ['--origin', 'http://127.0.0.1:' + server.address().port];
  assert.equal((await monitor(args)).ok, true);
  healthy = false;
  const result = await monitor(args);
  assert.equal(result.ok, false);
  assert.ok(!JSON.stringify(result).includes(secret));
});
