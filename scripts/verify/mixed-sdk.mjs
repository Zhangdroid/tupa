// Companion to the portable v1 mixed-client cases. No credentials or network needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const revision = 'a73d295214928c8e90732465842aca944ed9b8d4';
const root = await mkdtemp(join(tmpdir(), 'tupa-mixed-'));
const handles = [];
let store;

async function bundle(name, contents, directory, options = {}) {
  const outfile = join(root, name + '.mjs');
  await build({
    stdin: { contents, resolveDir: directory, loader: 'ts' },
    platform: 'node',
    target: 'node24',
    format: 'esm',
    bundle: true,
    outfile,
    ...options,
  });
  return import(pathToFileURL(outfile).href);
}

async function baseline() {
  // Only fixed source paths from this exact historical revision. Never fetch,
  // check out a branch or execute install scripts from a historical tree.
  const sources = {
    'offline.ts': 'packages/sdk/src/offline.ts',
    'client.ts': 'packages/sdk/src/index.ts',
    'index.ts': 'packages/schemas/src/index.ts',
    'finance.ts': 'packages/schemas/src/finance.ts',
    'entities.ts': 'packages/schemas/src/entities.ts',
  };
  for (const [file, path] of Object.entries(sources)) {
    const bytes = execFileSync('git', ['show', revision + ':' + path], {
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
    });
    await writeFile(join(root, file), bytes);
  }
  return bundle(
    'earlier',
    `export {TupaClient} from './client';
    export {OfflineReplica,sqliteDriver} from './offline';`,
    root,
    {
      alias: {
        '@tupa/schemas/finance': join(root, 'finance.ts'),
        '@tupa/schemas': join(root, 'index.ts'),
      },
      nodePaths: [resolve('packages/typescript/schemas/node_modules'), resolve('node_modules')],
    },
  );
}

try {
  const old = await baseline();
  const now = await bundle(
    'current',
    `
    export {TupaClient} from './packages/typescript/sdk/src/index';
    export {OfflineReplica,sqliteDriver} from './packages/typescript/sdk/src/offline';
    export {services} from './server/core/extensions';
    export {createApp} from './server/api/app';
    export {sqliteDatabase,localFiles} from './server/storage/local';`,
    resolve('.'),
  );
  store = now.services(
    { TUPA_AI: 'off' },
    {
      metadata: () => now.sqliteDatabase(root, resolve('server/storage/migrations')),
      objects: () => now.localFiles(root),
    },
    { version: 1 },
  );
  const origin = 'https://mixed.example.test';
  const app = now.createApp({
    ...store,
    origin,
    registration: 'open',
    pepper: randomUUID(),
    passwordIterations: 100000,
  });
  const transport = (url, init) => app.request(url instanceof URL ? url.href : url, init);
  const email = 'owner@example.test';
  const password = randomUUID();
  const earlier = new old.TupaClient(origin, undefined, transport);
  const current = new now.TupaClient(origin, undefined, transport);
  await earlier.register(email, password);
  await current.login(email, password);
  const { id: accountId, zoneId } = await current.account();
  const scope = { origin, accountId, zoneId };
  function open(sdk, client, file) {
    const db = new DatabaseSync(join(root, file));
    handles.push(db);
    return { db, replica: new sdk.OfflineReplica(sdk.sqliteDriver(db), scope, client) };
  }
  const { db, replica: left } = open(old, earlier, 'earlier.sqlite');
  const { replica: right } = open(now, current, 'current.sqlite');
  const due = '2027-01-01T12:00:00.000Z';
  const reminder = left.create('tupa.reminder', { title: 'Call', due });
  await left.sync();
  await right.sync();
  const reminderV1 = { seriesId: reminder.id, originalDue: due, occurrence: 0, state: 'completed' };
  right.update(reminder.id, { reminderV1 });
  left.update(reminder.id, { title: 'Call home' });
  await right.sync();
  await left.sync();
  await right.sync();
  assert.deepEqual(left.get(reminder.id), right.get(reminder.id));
  assert.deepEqual(left.get(reminder.id).payload, { title: 'Call home', due, reminderV1 });

  // One legacy page contains a compatible change followed by an unknown
  // reserved kind. The old parser must stop without advancing this cursor.
  const note = left.create('tupa.note', { title: 'Offline', content: 'First' });
  left.update(note.id, { content: 'Second' });
  const pending = left.pending();
  const status = left.status();
  assert.equal(status.pending, 2);
  right.update(reminder.id, { title: 'Changed' });
  const book = right.create('tupa.book', { title: 'A new kind' });
  await right.sync();
  await assert.rejects(left.sync(), (error) =>
    error.issues?.some((issue) => issue.path[0] === 'type'),
  );
  assert.deepEqual(left.status(), status);
  assert.deepEqual(left.pending(), pending);
  assert.equal(left.get(reminder.id).payload.title, 'Call home');
  db.close();

  // Upgrade the actual queue and inject a lost receipt. The next launch must
  // reuse both operation IDs without forking history or losing the old cursor.
  const session = current.syncProvider(scope);
  let sent;
  let attempts = 0;
  const unreliable = {
    ...session,
    async push(batch) {
      assert.deepEqual(batch, pending);
      attempts++;
      const receipt = await session.push(batch);
      if (!sent) {
        sent = receipt;
        throw Error('simulated_lost_receipt');
      }
      assert.deepEqual(receipt, sent);
      return receipt;
    },
  };
  const reopened = open(now, unreliable, 'earlier.sqlite');
  assert.deepEqual(reopened.replica.status(), status);
  assert.deepEqual(reopened.replica.pending(), pending);
  assert.equal(reopened.replica.get(note.id).payload.content, 'Second');
  await assert.rejects(reopened.replica.sync(), /simulated_lost_receipt/);
  assert.deepEqual(reopened.replica.pending(), pending);
  assert.equal(sent.items.length, 2);
  reopened.db.close();
  const { replica: upgraded } = open(now, unreliable, 'earlier.sqlite');
  await upgraded.sync();
  assert.equal(attempts, 2);
  await right.sync();
  assert.deepEqual(upgraded.pending(), []);
  assert.deepEqual(upgraded.status(), right.status());
  assert.deepEqual(upgraded.list(), right.list());
  assert.equal(upgraded.get(note.id).payload.content, 'Second');
  assert.equal(upgraded.get(book.id).payload.title, 'A new kind');
  assert.equal(upgraded.get(reminder.id).payload.title, 'Changed');
  const page = await current.syncProvider(scope).pull(status.cursor, 30);
  assert.deepEqual(
    page.items.filter((row) => row.record.id === note.id).map((row) => row.record),
    sent.items,
  );
  console.log('Mixed SDK replay passed for ' + revision + ' and the working tree.');
} finally {
  for (const db of handles) if (db.isOpen) db.close();
  store?.close();
  await rm(root, { recursive: true, force: true });
}
