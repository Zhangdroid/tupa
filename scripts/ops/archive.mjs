import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const format = 'tupa.cloud.archive';
const version = 1;
const manifestFile = 'manifest.json';
const recordsFile = 'records.ndjson';
const assetsDirectory = 'assets';
const sha256 = /^[a-f0-9]{64}$/;
const uuidv7 = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hlc = /^\d{13}-\d{6}-[a-f0-9-]{36}$/;
const recordType = /^[a-z][\w-]*(\.[a-z][\w-]*)+$/;
const directLimit = 32 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

class ArchiveError extends Error {}

function requireThat(condition, message) {
  if (!condition) throw new ArchiveError(message);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matches(pattern, value) {
  return typeof value === 'string' && pattern.test(value);
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function checksum(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function parseJson(bytes, message) {
  try {
    return JSON.parse(typeof bytes === 'string' ? bytes : decoder.decode(bytes));
  } catch {
    throw new ArchiveError(message);
  }
}

export function validateRecord(record) {
  requireThat(
    isObject(record) &&
      matches(uuidv7, record.id) &&
      matches(uuidv7, record.zoneId) &&
      matches(recordType, record.type) &&
      record.schemaVersion === 1 &&
      typeof record.createdAt === 'string' &&
      Number.isFinite(Date.parse(record.createdAt)) &&
      matches(hlc, record.updatedAt) &&
      typeof record.updatedBy === 'string' &&
      record.updatedBy.length > 0 &&
      record.updatedBy.length <= 256 &&
      typeof record.deleted === 'boolean' &&
      isObject(record.payload) &&
      isObject(record.clocks) &&
      Object.values(record.clocks).every((stamp) => matches(hlc, stamp)),
    'Invalid cloud record in archive.',
  );
  if (record.payload.assetId !== undefined) {
    requireThat(matches(sha256, record.payload.assetId), 'Invalid record asset hash.');
  }
}

function validateAssets(assets) {
  requireThat(Array.isArray(assets), 'Invalid asset listing.');
  let previous = '';
  for (const asset of assets) {
    requireThat(
      isObject(asset) &&
        matches(sha256, asset.hash) &&
        asset.hash > previous &&
        isCount(asset.size),
      'Invalid or unordered asset entry.',
    );
    previous = asset.hash;
  }
}

// Restore cancelled transfers as adjacent pairs before applying surviving
// transfers. Archive order may differ from the original commit order.
function restoreOrder(records) {
  const reversed = new Map();
  for (const record of records) {
    if (record.type !== 'tupa.repaymentReversal') continue;
    const id = record.payload.reversal?.repaymentId;
    requireThat(id && !reversed.has(id), 'Invalid reversal reference.');
    reversed.set(id, record);
  }
  const participants = [],
    ordinary = [],
    linked = [],
    pairs = [],
    payments = [],
    relations = [];
  for (const record of records) {
    if (record.type === 'tupa.repaymentReversal') continue;
    if (record.type === 'tupa.participant') participants.push(record);
    else if (record.type === 'tupa.relation') relations.push(record);
    else if (record.type === 'tupa.visit' || record.type === 'tupa.highlight') linked.push(record);
    else if (record.type !== 'tupa.repayment') ordinary.push(record);
    else if (reversed.has(record.id)) {
      pairs.push(record, reversed.get(record.id));
      reversed.delete(record.id);
    } else payments.push(record);
  }
  requireThat(!reversed.size, 'Missing reversed repayment.');
  return [...participants, ...ordinary, ...linked, ...pairs, ...payments, ...relations];
}

function validateContents(records, assets, zoneId) {
  const assetHashes = new Set(assets.map(({ hash }) => hash));
  const byId = new Map();
  for (const record of records) {
    validateRecord(record);
    requireThat(record.zoneId === zoneId, 'The archive contains records from different zones.');
    requireThat(!byId.has(record.id), 'The archive contains a duplicate record ID.');
    byId.set(record.id, record);
    const assetId = record.payload.assetId;
    requireThat(
      assetId === undefined || assetHashes.has(assetId),
      'A record references an asset missing from the archive.',
    );
  }
  restoreOrder(records);
  function reference(id, type, live = false) {
    const target = byId.get(id);
    requireThat(
      target?.type === type && (!live || !target.deleted),
      'Missing or invalid ' + type + ' reference in archive.',
    );
  }
  for (const record of records) {
    const { type, payload } = record;
    // Visits and highlights can still refer to a tombstone. Restoring the
    // target later should reconnect the original records.
    if (type === 'tupa.visit' || type === 'tupa.highlight') {
      const fact = type === 'tupa.visit' ? payload.visit : payload.highlight;
      reference(fact?.participantId, 'tupa.participant');
      if (type === 'tupa.visit') reference(fact.placeId, 'tupa.place');
      else reference(fact.bookId, 'tupa.book');
    }
    if (type === 'tupa.purchase' && !record.deleted) {
      const purchase = payload.purchase;
      const payers = purchase?.payers ?? [{ participant: purchase?.payer }];
      requireThat(
        Array.isArray(payers) && Array.isArray(purchase?.shares),
        'Invalid purchase in archive.',
      );
      for (const row of [...payers, ...purchase.shares])
        reference(row?.participant, 'tupa.participant', true);
    }
    if (type === 'tupa.repayment') reference(payload.repayment?.purchaseId, 'tupa.purchase', true);
    if (type !== 'tupa.relation') continue;
    const { from, to } = payload;
    const endpoint = (id) => byId.has(id) && byId.get(id).type !== 'tupa.relation';
    requireThat(
      from !== to && endpoint(from) && endpoint(to),
      'A relation has invalid endpoints in the archive.',
    );
  }
}

export function client({ url, token, zone, fetch: fetchRequest = globalThis.fetch }) {
  let base;
  try {
    base = new URL(url);
  } catch {
    throw new ArchiveError('Set TUPA_URL to the server origin.');
  }
  requireThat(
    (base.protocol === 'https:' ||
      (base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) &&
      !base.username &&
      !base.password &&
      base.pathname === '/' &&
      !base.search &&
      !base.hash,
    'Set TUPA_URL to HTTPS or a loopback development server.',
  );
  requireThat(typeof token === 'string' && token.trim(), 'Set TUPA_TOKEN to a bearer token.');
  requireThat(zone === undefined || matches(uuidv7, zone), 'Set TUPA_ZONE to a zone ID.');
  return async (method, path, { body, headers } = {}) => {
    let response;
    try {
      response = await fetchRequest(new URL(path, base), {
        method,
        body,
        headers: {
          authorization: `Bearer ${token}`,
          ...(zone ? { 'x-zone-id': zone } : {}),
          ...headers,
        },
        redirect: 'error',
      });
    } catch {
      throw new ArchiveError(`${method} ${path.split('?')[0]} could not reach the server.`);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ArchiveError(`${method} ${path.split('?')[0]} failed (HTTP ${response.status}).`);
    }
    return response;
  };
}

async function listRecords(request) {
  const records = new Map();
  let cursor = 0;
  let hasMore;
  do {
    const response = await request('GET', `/v1/sync?cursor=${cursor}&limit=50`);
    const page = parseJson(await response.text(), 'Invalid sync response.');
    requireThat(
      isObject(page) &&
        Array.isArray(page.items) &&
        isCount(page.cursor) &&
        page.cursor >= cursor &&
        typeof page.hasMore === 'boolean' &&
        (!page.hasMore || page.cursor > cursor),
      'Invalid sync page or cursor.',
    );
    let previous = cursor;
    for (const item of page.items) {
      requireThat(
        isObject(item) && isCount(item.seq) && item.seq > previous && item.seq <= page.cursor,
        'Invalid or unordered sync item.',
      );
      validateRecord(item.record);
      const current = records.get(item.record.id);
      requireThat(
        !current || current.zoneId === item.record.zoneId,
        'The sync feed returned records from different zones.',
      );
      records.set(item.record.id, item.record);
      previous = item.seq;
    }
    cursor = page.cursor;
    hasMore = page.hasMore;
  } while (hasMore);
  return { records: Array.from(records.values()), cursor };
}

async function listAssets(request) {
  const assets = [];
  let after;
  do {
    const response = await request('GET', after ? `/v1/assets?after=${after}` : '/v1/assets');
    const page = parseJson(await response.text(), 'Invalid assets response.');
    requireThat(isObject(page), 'Invalid assets page.');
    validateAssets(page.items);
    const first = page.items[0]?.hash;
    const last = page.items.at(-1)?.hash;
    requireThat(!after || !first || first > after, 'Invalid asset cursor.');
    requireThat(
      page.next === undefined || (last !== undefined && page.next === last),
      'Invalid asset cursor.',
    );
    assets.push(...page.items.map(({ hash, size }) => ({ hash, size })));
    after = page.next;
  } while (after);
  return assets;
}

async function requireDirectory(path) {
  requireThat((await lstat(path)).isDirectory(), 'Invalid archive directory.');
}

async function readRegularFile(path, read) {
  requireThat((await lstat(path)).isFile(), 'Invalid archive file.');
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    requireThat((await file.stat()).isFile(), 'Invalid archive file.');
    return await read(file);
  } finally {
    await file.close();
  }
}

function checkAsset(bytes, asset) {
  requireThat(
    bytes.length === asset.size && checksum(bytes) === asset.hash,
    `Asset failed integrity check (${asset.hash}).`,
  );
}

async function downloadAsset(path, request, asset) {
  const response = await request('GET', `/v1/assets/${asset.hash}`);
  const file = await open(path, 'wx', 0o600);
  const digest = createHash('sha256');
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      requireThat(size <= asset.size, 'Asset failed integrity check.');
      digest.update(chunk);
      await file.writeFile(chunk);
    }
    requireThat(
      size === asset.size && digest.digest('hex') === asset.hash,
      'Asset failed integrity check.',
    );
  } finally {
    await file.close();
  }
}

// Verify the complete source even on resume. The server also checks its
// stored parts and the assembled digest before publishing the asset.
async function verifyFile(file, asset, partSize = 4 * 1024 * 1024, onPart) {
  const message = 'Asset failed integrity check.';
  requireThat((await file.stat()).size === asset.size, message);
  const hash = createHash('sha256');
  for (let offset = 0, part = 1; offset < asset.size; offset += partSize, part++) {
    const bytes = Buffer.allocUnsafe(Math.min(asset.size - offset, partSize));
    let pos = 0;
    while (pos < bytes.length) {
      const { bytesRead } = await file.read(bytes, pos, bytes.length - pos, offset + pos);
      requireThat(bytesRead > 0, message);
      pos += bytesRead;
    }
    hash.update(bytes);
    if (onPart) await onPart(bytes, part);
  }
  requireThat(
    hash.digest('hex') === asset.hash && (await file.stat()).size === asset.size,
    message,
  );
}

async function uploadParts(file, request, asset, partSize) {
  const spec = { hash: asset.hash, size: asset.size };
  const res = await request('POST', '/v1/assets/uploads', {
    body: JSON.stringify(spec),
    headers: { 'content-type': 'application/json' },
  });
  const upload = parseJson(await res.text(), 'Invalid upload.');
  const receipt = (object) =>
    isObject(object) && object.hash === spec.hash && object.size === spec.size;
  requireThat(receipt(upload), 'Invalid upload.');
  if (upload.complete === true) return;
  requireThat(
    matches(uuidv7, upload.id) && upload.partSize === partSize && Array.isArray(upload.parts),
    'Invalid upload.',
  );
  const received = new Set(upload.parts);
  const path = '/v1/assets/uploads/' + upload.id;
  await verifyFile(file, asset, partSize, async (bytes, part) => {
    if (received.has(part)) return;
    const hash = checksum(bytes);
    const put = await request('PUT', path + '/parts/' + part, {
      body: bytes,
      headers: { 'content-type': 'application/octet-stream', 'x-part-sha256': hash },
    });
    const saved = parseJson(await put.text(), 'Invalid part receipt.');
    requireThat(saved?.part === part && saved.hash === hash, 'Invalid part receipt.');
  });
  let done,
    receivedCount = 0;
  for (;;) {
    done = await request('POST', path + '/complete');
    if (done.status !== 202) break;
    const step = parseJson(await done.text(), 'Invalid upload receipt.');
    requireThat(
      Number.isSafeInteger(step?.received) &&
        step.received > receivedCount &&
        step.received < Math.ceil(asset.size / partSize),
      'Invalid upload receipt.',
    );
    receivedCount = step.received;
  }
  requireThat(
    receipt(parseJson(await done.text(), 'Invalid upload receipt.')),
    'Invalid upload receipt.',
  );
}

export async function exportArchive(directory, options) {
  const request = client(options);
  const path = resolve(directory);
  const { records, cursor } = await listRecords(request);
  const assets = await listAssets(request);
  const zoneId = options.zone ?? records[0]?.zoneId ?? null;
  return writeArchive(path, request, { records, assets, zoneId, cursor });
}

export async function writeArchive(path, request, { records, assets, zoneId, cursor }) {
  validateAssets(assets);
  validateContents(records, assets, zoneId);
  await mkdir(path, { mode: 0o700 });
  const assetPath = join(path, assetsDirectory);
  await mkdir(assetPath, { mode: 0o700 });
  for (const asset of assets) {
    await downloadAsset(join(assetPath, asset.hash), request, asset);
  }
  const lines = records.map((record) => `${JSON.stringify(record)}\n`).join('');
  const manifest = {
    format,
    version,
    exportedAt: new Date().toISOString(),
    zoneId,
    cursor,
    records: { count: records.length, sha256: checksum(lines) },
    assets,
  };
  await writeFile(join(path, recordsFile), lines, { flag: 'wx', mode: 0o600 });
  await writeFile(join(path, manifestFile), `${JSON.stringify(manifest, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  return { records: records.length, assets: assets.length };
}

export async function readArchive(directory) {
  const path = resolve(directory);
  const assetPath = join(path, assetsDirectory);
  await requireDirectory(path);
  const manifest = parseJson(
    await readRegularFile(join(path, manifestFile), (file) => file.readFile()),
    'Invalid archive manifest.',
  );
  requireThat(
    isObject(manifest) &&
      manifest.format === format &&
      manifest.version === version &&
      typeof manifest.exportedAt === 'string' &&
      Number.isFinite(Date.parse(manifest.exportedAt)) &&
      isCount(manifest.cursor) &&
      (manifest.zoneId === null || matches(uuidv7, manifest.zoneId)) &&
      isObject(manifest.records) &&
      isCount(manifest.records.count) &&
      matches(sha256, manifest.records.sha256),
    'Invalid or unsupported archive manifest.',
  );
  validateAssets(manifest.assets);
  // Some ZIP tools leave out an empty folder.
  if (manifest.assets.length) await requireDirectory(assetPath);
  const bytes = await readRegularFile(join(path, recordsFile), (file) => file.readFile());
  requireThat(checksum(bytes) === manifest.records.sha256, 'Records failed integrity check.');
  let lines;
  try {
    lines = decoder.decode(bytes).split('\n');
  } catch {
    throw new ArchiveError('Records must be valid UTF-8.');
  }
  requireThat(lines.pop() === '', 'Records must be newline-terminated.');
  requireThat(lines.length === manifest.records.count, 'The record count does not match.');
  const records = lines.map((line) => parseJson(line, 'Invalid JSON in records file.'));
  validateContents(records, manifest.assets, manifest.zoneId);
  for (const asset of manifest.assets) {
    await readRegularFile(join(assetPath, asset.hash), (file) => verifyFile(file, asset));
  }
  return { records, assets: manifest.assets, assetPath, zoneId: manifest.zoneId };
}

export async function verifyArchive(directory) {
  const { records, assets } = await readArchive(directory);
  return { records: records.length, assets: assets.length };
}

export async function importArchive(directory, options) {
  const request = client(options);
  const { records, assets, assetPath } = await readArchive(directory);
  // Discover incompatibility before uploading any asset or restoring records.
  let partSize;
  if (assets.some((a) => a.size > directLimit)) {
    const res = await request('GET', '/v1/assets/capabilities');
    const caps = parseJson(await res.text(), 'Invalid asset capabilities.');
    requireThat(
      caps?.streaming === true &&
        isCount(caps.multipartMaxBytes) &&
        assets.every((a) => a.size <= caps.multipartMaxBytes) &&
        isCount(caps.partSize) &&
        caps.partSize > 0 &&
        caps.partSize <= directLimit,
      'Destination cannot restore these large assets. Use a host with sufficient multipart capacity.',
    );
    partSize = caps.partSize;
  }
  for (const asset of assets) {
    await requireDirectory(assetPath);
    if (asset.size > directLimit) {
      await readRegularFile(join(assetPath, asset.hash), (file) =>
        uploadParts(file, request, asset, partSize),
      );
      continue;
    }
    const body = await readRegularFile(join(assetPath, asset.hash), (file) => file.readFile());
    checkAsset(body, asset);
    const response = await request('PUT', `/v1/assets/${asset.hash}`, {
      body,
      headers: { 'content-type': 'application/octet-stream' },
    });
    await response.body?.cancel();
  }
  for (const record of restoreOrder(records)) {
    const response = await request('POST', '/v1/restore', {
      body: JSON.stringify({ record }),
      headers: { 'content-type': 'application/json' },
    });
    await response.body?.cancel();
  }
  return { records: records.length, assets: assets.length };
}

async function main() {
  const [, , command, directory, ...extra] = process.argv;
  const commands = { export: exportArchive, import: importArchive, verify: verifyArchive };
  requireThat(
    Object.hasOwn(commands, command) && directory && extra.length === 0,
    'Usage: node scripts/ops/archive.mjs <export|import|verify> DIRECTORY',
  );
  const { records, assets } = await commands[command](directory, {
    url: process.env.TUPA_URL,
    token: process.env.TUPA_TOKEN,
    zone: process.env.TUPA_ZONE,
  });
  console.log(`Archive ${command} complete. ${records} records, ${assets} assets.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (cause) {
    const message =
      cause instanceof ArchiveError
        ? cause.message
        : 'Archive operation failed while accessing local files or reading the server response.';
    console.error(message);
    process.exitCode = 1;
  }
}
