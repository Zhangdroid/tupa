// Test process only. Run trusted adapter fixtures in a disposable directory.
// In particular the metadata protocol executes the suite's SQL verbatim.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = process.argv[2];
const { protocol, operations, version } = JSON.parse(readFileSync(0, 'utf8'));
if (
  !['node', 'workers'].includes(host) ||
  version !== 1 ||
  !['tupa.objects.v1', 'tupa.sqlite.v1'].includes(protocol)
)
  throw Error('invalid_adapter_request');
const root = mkdtempSync(join(tmpdir(), 'tupa-driver-'));
let proxy, adapter;
try {
  const source = host === 'node' ? 'local' : 'cloudflare';
  const outfile = join(root, 'adapter.mjs');
  await build({
    entryPoints: [
      fileURLToPath(new URL('../../server/storage/' + source + '.ts', import.meta.url)),
    ],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
  });
  const module = await import(pathToFileURL(outfile).href);
  const objects = protocol === 'tupa.objects.v1';
  if (host === 'node') {
    adapter = objects ? module.localFiles(root) : module.sqliteDatabase(root, root);
  } else {
    process.env.WRANGLER_SEND_METRICS = 'false';
    process.env.WRANGLER_LOG_PATH = join(root, 'wrangler.log');
    const { getPlatformProxy } = await import('wrangler');
    const configPath = join(root, 'wrangler.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        name: 'adapter-test',
        compatibility_date: '2026-12-01',
        d1_databases: [{ binding: 'DB', database_name: 'test', database_id: 'local-only' }],
        r2_buckets: [{ binding: 'ASSETS', bucket_name: 'test-objects' }],
      }),
    );
    proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: false });
    adapter = objects ? module.r2(proxy.env.ASSETS) : module.d1(proxy.env.DB);
  }
  if (adapter.protocol !== protocol) throw Error('wrong_adapter');
  const results = [];
  for (const { method, args } of operations) {
    try {
      let value;
      if (objects) {
        const store = adapter.storage;
        const [key, data] = args;
        if (method === 'get') {
          const bytes = await store.get(key);
          value = bytes === null ? null : Buffer.from(bytes).toString('base64');
        } else if (method === 'put')
          await store.put(key, Uint8Array.from(Buffer.from(data, 'base64')).buffer);
        else if (method === 'delete') await store.delete(key);
        else throw Error('unsupported');
      } else {
        if (!['run', 'all', 'batch'].includes(method)) throw Error('unsupported');
        value = await adapter.db[method](...args);
      }
      results.push({ ok: true, value: value ?? null });
    } catch {
      results.push({ ok: false });
    }
  }
  process.stdout.write(JSON.stringify({ version, protocol, results }) + '\n');
} finally {
  adapter?.close?.();
  await proxy?.dispose();
  rmSync(root, { recursive: true, force: true });
}
