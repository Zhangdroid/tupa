// Use only the runner's synthetic inputs and canned responses. No model credentials.
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { version, protocol, operations } = JSON.parse(readFileSync(0, 'utf8'));
const root = mkdtempSync(join(tmpdir(), 'tupa-retrieval-'));
let database;
try {
  const vector = protocol === 'tupa.vector-test.v1';
  if (version !== 1 || (!vector && protocol !== 'tupa.task-test.v1'))
    throw Error('invalid_request');
  const entryPoints = vector ? ['storage/local', 'runtime/vector-index'] : ['ai/capabilities'];
  await build({
    entryPoints: entryPoints.map((name) =>
      fileURLToPath(new URL('../../server/' + name + '.ts', import.meta.url)),
    ),
    outdir: root,
    entryNames: '[name]',
    outExtension: { '.js': '.mjs' },
    platform: 'node',
    format: 'esm',
    // Preserve module identity between the local SQLite connection and its index.
    splitting: true,
    bundle: true,
  });
  const load = (name) => import(pathToFileURL(join(root, name + '.mjs')).href);
  let execute;
  if (vector) {
    database = (await load('local')).sqliteDatabase(root, root);
    const { db } = database;
    await db.batch([
      ['CREATE TABLE records(zone TEXT,id TEXT,type TEXT,deleted INTEGER,PRIMARY KEY(zone,id))'],
      [
        'CREATE TABLE memory_parts(part_id INTEGER PRIMARY KEY AUTOINCREMENT,zone TEXT,id TEXT,model TEXT,vector TEXT)',
      ],
      // Mirror the product's cascading removal of derived parts on record edits.
      [
        `CREATE TRIGGER drop_index AFTER UPDATE ON records BEGIN
          DELETE FROM memory_parts WHERE zone=old.zone AND id=old.id;
        END`,
      ],
    ]);
    const lookup = (await load('vector-index')).vectorIndex('1');
    execute = async ({ method, args: [row] }) => {
      if (method === 'add') {
        await db.batch([
          ['INSERT INTO records VALUES(?,?,?,0)', row.zone, row.id, row.type],
          [
            'INSERT INTO memory_parts(zone,id,model,vector) VALUES(?,?,?,?)',
            row.zone,
            row.id,
            row.model,
            JSON.stringify(row.vector),
          ],
        ]);
        return null;
      }
      if (method === 'remove') {
        await db.run('UPDATE records SET deleted=1 WHERE zone=? AND id=?', row.zone, row.id);
        return null;
      }
      if (method !== 'lookup') throw Error('invalid_method');
      const result = await lookup({ ...row, db });
      return { parts: result.hits.map((hit) => hit.part), truncated: result.truncated };
    };
  } else {
    const taskHttp = (await load('capabilities')).taskAdapters.find(
      (entry) => entry.id === 'task-http',
    );
    execute = async ({ method, args: [input, status, reply] }) => {
      const task = taskHttp.tasks.find((entry) => entry.id === method);
      const requests = [];
      const value = await task.execute(task.parse(input), {
        model: 'fixture',
        credentials: {},
        endpoint: 'https://example.invalid/tasks',
        signal: new AbortController().signal,
        fetch: async (url, init) => {
          if (url !== 'https://example.invalid/tasks' || init.method !== 'POST')
            throw Error('invalid_transport');
          requests.push(JSON.parse(init.body));
          return Response.json(reply, { status });
        },
      });
      return { requests, value };
    };
  }
  const results = [];
  for (const op of operations) {
    try {
      results.push({ ok: true, value: await execute(op) });
    } catch {
      results.push({ ok: false });
    }
  }
  process.stdout.write(JSON.stringify({ version, protocol, results }) + '\n');
} finally {
  database?.close();
  rmSync(root, { recursive: true, force: true });
}
