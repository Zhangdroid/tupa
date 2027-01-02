// Disposable end-to-end check. Restrict every credential and both encrypted repositories to the fixture.
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile, mkdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { readArchive, importArchive } from '../ops/archive.mjs';
import { testDrive } from './copy-drives.mjs';
const drives = process.argv.includes('--drives');
const root = await mkdtemp(join(tmpdir(), 'tupa-check-copies-'));
const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
socket.close();
await once(socket, 'close');
const origin = 'http://127.0.0.1:' + port;
const secret = () => randomBytes(32).toString('hex');
const key = secret();
const env = {
  PATH: process.env.PATH,
  HOME: root,
  TMPDIR: tmpdir(),
  TUPA_DATA: join(root, 'source'),
  TUPA_URL: origin,
};
let child, token;
async function start(targets = []) {
  child = spawn(process.execPath, ['dist/server.mjs'], {
    stdio: 'inherit',
    env: {
      ...env,
      TUPA_HOST: '127.0.0.1',
      TUPA_BOOTSTRAP: key,
      TUPA_COPY_TARGETS: JSON.stringify(targets),
      TUPA_ORIGIN: origin,
      PORT: String(port),
      TUPA_AI: 'off',
    },
  });
  for (let i = 0; i < 200; i++) {
    if ((await fetch(origin + '/health').catch(() => null))?.ok) return;
    await wait(300);
  }
  throw Error('timeout');
}
async function stop() {
  if (child?.exitCode === null && !child.signalCode) {
    child.kill();
    await once(child, 'exit');
  }
}
async function call(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(origin + '/v1/' + path, {
    method,
    headers: {
      connection: 'close',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
    },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  assert.ok(res.ok, String(res.status));
  return res.status === 204 ? null : res.json();
}
async function setup(id, owner) {
  const directory = join(root, id);
  const password = join(root, id + '.key');
  await mkdir(directory, { mode: 0o700 });
  await writeFile(password, secret(), { mode: 0o600 });
  let vars = {
    ...env,
    RESTIC_PASSWORD_FILE: password,
    RESTIC_REPOSITORY: directory,
    TUPA_COPY_TOKEN: secret(),
  };
  if (drives) vars = await testDrive(vars, directory, id === 'nas' ? 'drive' : 'iclouddrive');
  const run = async (...args) =>
    JSON.parse(
      (
        await promisify(execFile)(process.execPath, ['scripts/ops/copies.mjs', ...args], {
          env: vars,
        })
      ).stdout,
    );
  const target = { id, owner, kind: 'local', ...(await run('init')) };
  if (drives) {
    assert.equal(target.kind, id === 'nas' ? 'google-drive' : 'icloud-drive');
    assert.deepEqual(await run('identity'), {
      kind: target.kind,
      repository: target.repository,
      tokenHash: target.tokenHash,
    });
  }
  return { directory: vars.RCLONE_CONFIG ?? directory, run, target };
}
async function change(target, rule) {
  const input = { target, rule, enabled: true, revision: (await call('copies')).revision };
  const { confirm } = await call('copies', input);
  return call('copies', { ...input, confirm });
}
try {
  await start();
  token = (
    await call('auth/register', { bootstrap: key, email: 'owner@example.test', password: secret() })
  ).accessToken;
  const { id: owner, zoneId: zone } = await call('me');
  await stop();
  const nas = await setup('nas', owner);
  const second = await setup('second', owner);
  await start([nas.target, second.target]);
  const note = await call('records', {
    type: 'tupa.note',
    payload: { title: 'Earlier', content: 'saved' },
  });
  await call('records', { type: 'tupa.person', payload: { name: 'Private' } });
  // Cross the direct upload limit and end with an incomplete block.
  const data = Buffer.alloc(32 * 1024 ** 2 + 1, 15);
  data[data.length - 1] = 99;
  const assetId = createHash('sha256').update(data).digest('hex');
  const upload = await call('assets/uploads', { hash: assetId, size: data.length });
  const path = 'assets/uploads/' + upload.id;
  for (let offset = 0, part = 1; offset < data.length; offset += upload.partSize, part++) {
    await call(path + '/parts/' + part, data.subarray(offset, offset + upload.partSize), 'PUT');
  }
  await call(path + '/complete', {});
  await call('records', { type: 'tupa.file', payload: { assetId, title: 'Receipt' } });
  await call('records', { type: 'tupa.photo', payload: { assetId } });
  assert.deepEqual((await nas.run('save')).results, []);
  const estimate = await change('nas', { scope: 'all' });
  assert.equal(estimate.bytes, data.length);
  assert.equal(estimate.count, 4);
  await change('second', { scope: 'item', zone, id: note.id });
  const first = (await nas.run('save')).results[0];
  assert.equal(first.records, 4);
  assert.equal(first.files, 1);
  const single = (await second.run('save')).results[0];
  assert.equal(single.records, 1);
  assert.equal(single.files, 0);
  assert.deepEqual((await nas.run('save')).results, []);
  await call('records/' + note.id, { patch: { title: 'Changed' } }, 'PATCH');
  await rename(second.directory, second.directory + '-offline');
  await assert.rejects(second.run('save'), (error) => {
    assert.equal(error.stdout, '');
    assert.ok(!error.stderr.includes(root));
    if (drives) assert.match(error.stderr, /drive authorization/);
    return true;
  });
  await nas.run('save');
  const current = async () => (await call('copies?id=' + note.id)).items[0].locations;
  assert.deepEqual(
    (await current()).map((l) => l.state),
    ['verified', 'failed'],
  );
  assert.equal((await current())[1].snapshot, single.snapshot);
  assert.equal((await call('copies')).targets[1].problem, 'failed');
  await rename(second.directory + '-offline', second.directory);
  await second.run('save');
  assert.deepEqual(
    (await current()).map((l) => l.state),
    ['verified', 'verified'],
  );
  assert.equal((await call('copies')).targets[1].problem, undefined);
  assert.equal((await second.run('list')).items.length, 2);
  assert.equal((await second.run('verify', single.snapshot)).records, 1);
  const restored = join(root, 'recovered');
  await nas.run('restore', first.snapshot, restored);
  assert.deepEqual(await readFile(join(restored, 'assets', assetId)), data);
  await assert.rejects(nas.run('restore', first.snapshot, restored));
  const extracted = join(root, 'extracted');
  await nas.run('restore', first.snapshot, extracted, note.id);
  assert.equal((await readArchive(extracted)).records[0].payload.title, 'Earlier');
  const fresh = await call('zones', { name: 'Restored' });
  await importArchive(restored, { url: origin, token, zone: fresh.id });
  const old = await fetch(origin + '/v1/records/' + note.id, {
    headers: { authorization: 'Bearer ' + token, 'x-zone-id': fresh.id },
  });
  assert.equal((await old.json()).payload.title, 'Earlier');
  assert.equal((await call('records/' + note.id)).payload.title, 'Changed');
  console.log(
    'Two encrypted destinations, outage, deduplication, history and isolated recovery passed.',
  );
} finally {
  await stop();
  await rm(root, { recursive: true, force: true });
}
