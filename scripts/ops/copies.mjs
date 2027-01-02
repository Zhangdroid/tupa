// One independent, encrypted repository per runner. No access to the server database.
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, cp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { driveSettings } from './copy-drives.mjs';
import { repository } from './vault-repository.mjs';
import { client, writeArchive, readArchive, validateRecord } from './archive.mjs';

const tag = 'tupa-records-v1';
function ensure(condition) {
  if (!condition) throw Error('copy_failed');
}
async function scratch(run) {
  const path = await mkdtemp(join(tmpdir(), 'tupa-copy-'));
  try {
    return await run(path);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}

async function getSelection(request, info, budget) {
  const records = [],
    files = new Map();
  let after = '',
    bytes = 0;
  const query = new URLSearchParams(info);
  do {
    const page = await (
      await request('GET', '/v1/copy-run?' + query + '&after=' + encodeURIComponent(after))
    ).json();
    for (const { record, size } of page.items) {
      validateRecord(record);
      ensure(record.zoneId === info.zone && record.id > (records.at(-1)?.id ?? ''));
      records.push(record);
      const hash = record.payload.assetId;
      if (hash) {
        ensure(Number.isSafeInteger(size) && size >= 0);
        if (!files.has(hash)) bytes += size;
        files.set(hash, size);
      }
    }
    if (page.next) ensure(page.next > after && page.next === records.at(-1)?.id);
    after = page.next;
  } while (after);
  ensure(!budget || bytes <= budget);
  const assets = [...files.keys()]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((hash) => ({ hash, size: files.get(hash) }));
  return { records, assets, zoneId: info.zone, cursor: info.cursor };
}

async function transfer(repo, request, info, budget) {
  const report = async (state, snapshot) => {
    const res = await request('POST', '/v1/copy-run', {
      body: JSON.stringify({ ...info, state, snapshot }),
      headers: { 'content-type': 'application/json' },
    });
    ensure((await res.json()).ok);
  };
  let problem = 'failed';
  try {
    await report('copying');
    return await scratch(async (root) => {
      const archive = join(root, 'archive');
      const query = new URLSearchParams(info);
      const selection = await getSelection(request, info, budget);
      if (!selection.records.length) {
        await report('empty');
        return { empty: true };
      }
      // Require a self-contained archive. Never silently follow a link into an excluded record.
      problem = 'blocked';
      await writeArchive(
        archive,
        (method, path) => request(method, '/v1/copy-run/' + path.split('/').at(-1) + '?' + query),
        selection,
      );
      problem = 'failed';
      await report('copying');
      const snapshot = await repo.save(archive);
      await report('checking');
      const copy = await repo.extract(root, snapshot, archive);
      const verified = await readArchive(copy);
      ensure(verified.zoneId === info.zone && verified.records.length === selection.records.length);
      await report('verified', snapshot);
      return { snapshot, records: verified.records.length, files: verified.assets.length };
    });
  } catch {
    await report(problem).catch(() => {});
    return { problem };
  }
}

export async function saveCopies(openRepository, options, budget = 0) {
  const request = client(options);
  const plan = await (await request('GET', '/v1/copy-run')).json();
  let repo;
  try {
    repo = await openRepository();
    if (repo.kind || plan.kind === 'google-drive' || plan.kind === 'icloud-drive')
      ensure(repo.kind === plan.kind);
    ensure((await repo.check()) === plan.repository);
  } catch {
    for (const { id: zone, cursor, pending } of plan.zones) {
      if (!pending) continue;
      await request('POST', '/v1/copy-run', {
        body: JSON.stringify({ zone, cursor, revision: plan.revision, state: 'failed' }),
        headers: { 'content-type': 'application/json' },
      })
        .then((r) => r.body?.cancel())
        .catch(() => {});
    }
    throw Error('repository_unavailable');
  }
  const results = [];
  for (const { id: zone, cursor, pending } of plan.zones) {
    if (!pending) continue;
    results.push(await transfer(repo, request, { zone, cursor, revision: plan.revision }, budget));
  }
  return { ok: results.every((r) => !r.problem), results };
}

async function restoreCopy(repo, snapshot, destination, item) {
  return scratch(async (root) => {
    const copy = await repo.extract(root, snapshot);
    const { records, assets, assetPath, zoneId } = await readArchive(copy);
    const selected = item ? records.filter((r) => r.id === item) : records;
    ensure(selected.length);
    if (destination) {
      ensure(isAbsolute(destination));
      const parent = await realpath(resolve(destination, '..'));
      const path = join(parent, resolve(destination).split(sep).at(-1));
      for (const raw of [process.env.RESTIC_REPOSITORY, process.env.TUPA_DATA]) {
        if (raw && isAbsolute(raw)) {
          const dir = await realpath(raw);
          ensure(path !== dir && !path.startsWith(dir + sep));
        }
      }
      // Never overwrite a live record or an existing directory.
      if (item) {
        const files = assets.filter((a) => a.hash === selected[0].payload.assetId);
        await writeArchive(
          path,
          async (_, name) => {
            const { createReadStream } = await import('node:fs');
            return { body: createReadStream(join(assetPath, name.split('/').at(-1))) };
          },
          { records: selected, assets: files, zoneId, cursor: 0 },
        );
        await readArchive(path);
      } else {
        await mkdir(path, { mode: 0o700 });
        try {
          for (const name of ['manifest.json', 'records.ndjson', 'assets'])
            await cp(join(copy, name), join(path, name), {
              recursive: true,
              force: false,
              errorOnExist: true,
            });
          await readArchive(path);
        } catch (error) {
          await rm(path, { recursive: true, force: true });
          throw error;
        }
      }
    }
    return {
      ok: true,
      records: selected.length,
      files: item ? Number(!!selected[0].payload.assetId) : assets.length,
    };
  });
}

async function main([action, key, destination, item, ...extra], env) {
  process.umask(0o077);
  ensure(!extra.length);
  // Pass only repository credentials. Cloud source tokens are never passed to restic.
  const drive = env.RESTIC_REPOSITORY?.startsWith('rclone:');
  const keys = ['PATH', 'HOME', 'TMPDIR', 'RESTIC_REPOSITORY', 'RESTIC_PASSWORD_FILE'];
  if (!drive)
    keys.push(
      'AWS_ACCESS_KEY_ID',
      'AWS_SECRET_ACCESS_KEY',
      'AWS_SESSION_TOKEN',
      'AWS_DEFAULT_REGION',
      'AWS_REGION',
      'B2_ACCOUNT_ID',
      'B2_ACCOUNT_KEY',
    );
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => keys.includes(k)));
  const openRepository = async () => {
    if (!drive) return repository(clean, env.TUPA_DATA, 0, tag);
    const { kind, settings } = await driveSettings(env);
    return { kind, ...(await repository({ ...clean, ...settings }, env.TUPA_DATA, 0, tag)) };
  };
  if (action === 'save') {
    const token = env.TUPA_COPY_TOKEN;
    ensure(!key && /^[a-f0-9]{64}$/.test(token));
    const budget = Number(env.TUPA_COPY_MAX_BYTES ?? 0);
    ensure(Number.isSafeInteger(budget) && budget >= 0);
    return saveCopies(openRepository, { url: env.TUPA_URL, token: 'copy_' + token }, budget);
  }
  const repo = await openRepository();
  if (action === 'list' && !key) return { items: await repo.snapshots(tmpdir()) };
  if (action === 'verify' && key && !destination) return restoreCopy(repo, key);
  if (action === 'restore' && key && destination) return restoreCopy(repo, key, destination, item);
  ensure(!key && ['init', 'identity'].includes(action));
  const token = env.TUPA_COPY_TOKEN;
  ensure(/^[a-f0-9]{64}$/.test(token));
  if (action === 'init') await repo.init();
  return {
    kind: repo.kind,
    repository: await repo.check(),
    tokenHash: createHash('sha256').update(token).digest('hex'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await main(process.argv.slice(2), process.env);
    console.log(JSON.stringify(result));
    if (result.ok === false) process.exitCode = 1;
  } catch {
    console.error(
      process.env.RESTIC_REPOSITORY?.startsWith('rclone:')
        ? 'Copy failed. Check the encrypted rclone config, drive authorization and repository identity. See docs/operate/record-copies.md.'
        : 'Copy failed. Check the private repository, source and selected records.',
    );
    process.exitCode = 1;
  }
}
