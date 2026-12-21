import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readArchive, validateRecord } from './archive.mjs';

const names = ['records.json', 'records.csv', 'records.md'];
const format = 'tupa.portable-export';
const sha = /^[0-9a-f]{64}$/;

function check(condition) {
  if (!condition) throw Error('invalid_portable_export');
}
function cell(raw) {
  let text = String(raw ?? '').replaceAll('\0', '\\0');
  // Spreadsheet formula activation also occurs after stripping whitespace or controls.
  if (/^[\p{Z}\p{C}]*[=+@-]|^[\t\r\n]/u.test(text.normalize('NFKC'))) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
function label(payload) {
  return [payload.title, payload.name, payload.subject].find((v) => typeof v === 'string') ?? '';
}
function* render(name, records) {
  if (name === 'records.json') {
    yield '[\n';
    for (const [i, record] of records.entries()) yield (i ? ',\n' : '') + JSON.stringify(record);
    yield '\n]\n';
  } else if (name === 'records.csv') {
    yield 'id,zoneId,type,deleted,createdAt,updatedAt,source,label,payload\r\n';
    for (const r of records)
      yield (
        [
          r.id,
          r.zoneId,
          r.type,
          r.deleted,
          r.createdAt,
          r.updatedAt,
          r.source,
          label(r.payload),
          JSON.stringify(r.payload),
        ]
          .map(cell)
          .join(',') + '\r\n'
      );
  } else {
    yield '# Tupa records\n';
    for (const r of records) {
      yield '\n## ' + r.id + '\n\n';
      // Keep all input in indented plain code. No user-controlled Markdown
      // headings, HTML, images, executable fence labels or destination paths.
      const lines = [r.type, r.createdAt, r.deleted ? 'Deleted' : 'Live', label(r.payload)];
      if (typeof r.payload.content === 'string') lines.push(r.payload.content);
      lines.push(JSON.stringify(r.payload, null, 2));
      yield lines
        .join('\n')
        .split(/\r\n?|\n|\u2028|\u2029/)
        .map((line) => '    ' + line + '\n')
        .join('');
    }
  }
}
async function regular(path, read) {
  check((await lstat(path)).isFile());
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    check((await handle.stat()).isFile());
    return await read(handle);
  } finally {
    await handle.close();
  }
}
async function consume(chunks, output) {
  const file = output ? await open(output, 'wx', 0o600) : undefined;
  const digest = createHash('sha256');
  let size = 0;
  try {
    for await (const chunk of chunks) {
      digest.update(chunk);
      size += Buffer.byteLength(chunk);
      if (file) await file.writeFile(chunk);
    }
    return { size, hash: digest.digest('hex') };
  } finally {
    await file?.close();
  }
}
async function fileInfo(path, output) {
  return regular(path, (file) => consume(file.createReadStream({ autoClose: false }), output));
}
function selection(archive, includeDeleted) {
  const records = archive.records
    .filter((r) => includeDeleted || !r.deleted)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const linked = new Set(records.map((r) => r.payload.assetId));
  const assets = archive.assets
    .filter((a) => linked.has(a.hash))
    .map(({ hash, size }) => ({ hash, size }));
  return { records, assets };
}
async function describe(archive, includeDeleted, withAssets, output) {
  const { records, assets } = selection(archive, includeDeleted);
  const files = {};
  for (const name of names)
    files[name] = await consume(render(name, records), output && join(output, name));
  return {
    format,
    version: 1,
    zoneId: archive.zoneId,
    includeDeleted,
    withAssets,
    records: records.length,
    assets,
    files,
  };
}
async function directory(path, expected) {
  check((await lstat(path)).isDirectory());
  const ordered = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  check(isDeepStrictEqual((await readdir(path)).sort(ordered), [...expected].sort(ordered)));
}
function summary(manifest) {
  return {
    records: manifest.records,
    assets: manifest.withAssets ? manifest.assets.length : 0,
    includeDeleted: manifest.includeDeleted,
  };
}
export async function portableExport(
  source,
  destination,
  { includeDeleted = false, withAssets = false } = {},
) {
  check(typeof includeDeleted === 'boolean' && typeof withAssets === 'boolean');
  // Verify the whole archive, even omitted tombstones and unlinked bytes.
  const archive = await readArchive(source);
  const parent = dirname(resolve(destination));
  check((await lstat(parent)).isDirectory());
  const output = join(await realpath(parent), basename(resolve(destination)));
  const path = relative(await realpath(source), output);
  check(path === '..' || path.startsWith('..' + sep));
  await mkdir(output, { mode: 0o700 });
  const manifest = await describe(archive, includeDeleted, withAssets, output);
  if (withAssets) {
    const dir = join(output, 'assets');
    await mkdir(dir, { mode: 0o700 });
    for (const asset of manifest.assets) {
      check((await lstat(archive.assetPath)).isDirectory());
      const copy = await fileInfo(join(archive.assetPath, asset.hash), join(dir, asset.hash));
      check(isDeepStrictEqual(copy, asset));
    }
  }
  // An incomplete export never receives a completion manifest.
  await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return verifyPortable(output);
}
export async function verifyPortable(folder, source) {
  check((await lstat(folder)).isDirectory());
  const manifest = await regular(join(folder, 'manifest.json'), async (file) =>
    JSON.parse(await file.readFile('utf8')),
  );
  const { withAssets, includeDeleted, assets } = manifest;
  check(
    manifest.format === format &&
      manifest.version === 1 &&
      typeof withAssets === 'boolean' &&
      typeof includeDeleted === 'boolean' &&
      Number.isSafeInteger(manifest.records) &&
      manifest.records >= 0 &&
      Array.isArray(assets),
  );
  await directory(folder, [...names, 'manifest.json', ...(withAssets ? ['assets'] : [])]);
  for (const name of names)
    check(isDeepStrictEqual(await fileInfo(join(folder, name)), manifest.files[name]));
  const dir = join(folder, 'assets');
  let previous = '';
  for (const asset of assets) {
    check(
      typeof asset.hash === 'string' &&
        sha.test(asset.hash) &&
        asset.hash > previous &&
        Number.isSafeInteger(asset.size) &&
        asset.size >= 0,
    );
    previous = asset.hash;
  }
  if (withAssets) {
    await directory(
      dir,
      assets.map((a) => a.hash),
    );
    for (const asset of assets)
      check(isDeepStrictEqual(await fileInfo(join(dir, asset.hash)), asset));
  }
  let original;
  if (source) original = await readArchive(source);
  else {
    const records = await regular(join(folder, 'records.json'), async (file) =>
      JSON.parse(await file.readFile('utf8')),
    );
    check(Array.isArray(records) && records.length === manifest.records);
    const hashes = new Set(assets.map((asset) => asset.hash));
    let last = '';
    for (const row of records) {
      validateRecord(row);
      check(
        row.zoneId === manifest.zoneId &&
          row.id > last &&
          (!row.payload.assetId || hashes.has(row.payload.assetId)),
      );
      last = row.id;
    }
    original = { records, assets, zoneId: manifest.zoneId };
  }
  // Re-render from the verified original when available. Standalone checks
  // also compare every derived file against the canonical JSON records.
  check(isDeepStrictEqual(await describe(original, includeDeleted, withAssets), manifest));
  return summary(manifest);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const [mode, path, ...args] = process.argv.slice(2);
    check(path);
    let report;
    if (mode === 'export') {
      const [out, ...flags] = args;
      check(
        out &&
          !out.startsWith('--') &&
          new Set(flags).size === flags.length &&
          flags.every((arg) => ['--include-deleted', '--with-assets'].includes(arg)),
      );
      report = await portableExport(path, out, {
        includeDeleted: flags.includes('--include-deleted'),
        withAssets: flags.includes('--with-assets'),
      });
    } else {
      check(
        mode === 'verify' &&
          (!args.length || (args.length === 2 && args[0] === '--archive' && args[1])),
      );
      report = await verifyPortable(path, args[1]);
    }
    console.log(JSON.stringify({ ok: true, ...report }));
  } catch {
    console.error(
      'Portable export failed. Check the arguments, input integrity and destination. See docs/operate/cloud-archive.md.',
    );
    process.exitCode = 1;
  }
}
