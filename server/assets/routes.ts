import {
  day,
  digest,
  id,
  random,
  requireThat,
  type DB,
  type Platform,
  type Statement,
} from '../core/platform';
import { z } from 'zod';
import type { CloudApp } from '../api/types';
import { thumbnailLimit } from '@tupa/schemas/thumbnails';
import { appAttachment } from '../apps/attachments';
import { recheckPrincipal } from '../auth/credentials';
import { encode, photoResponse, photoType } from './pictures';
import { sharedGuard, recheckShared } from '../sharing/members';
import { quotaOfZone } from './quota';
import { finishCloud } from './cloud-upload';
import { verifiedRange } from './range';
import { maxBytes, streamLimit, partSize } from './limits';

const pageSize = 100;
const downloadLifetime = 15 * 60 * 1000;
const writeLease = 60 * 60 * 1000;

const hashInput = z.string().regex(/^[a-f0-9]{64}$/);
const uploadInput = z.strictObject({
  hash: hashInput,
  size: z.int().nonnegative(),
});

interface Asset {
  hash: string;
  size: number;
  storage_key: string | null;
}

interface Upload {
  id: string;
  hash: string;
  size: number;
  expires: number;
}

interface Part {
  part: number;
  hash: string;
  storage_key: string;
}

const owner = `
  FROM zones JOIN spaces ON spaces.id = zones.space JOIN users ON users.id = spaces.owner
  WHERE zones.id = ? AND users.deleting = 0
`;

// Quota belongs to the owner and covers all their zones, including active reservations.
const withinQuota = `
  AND ? + COALESCE((
    SELECT SUM(blobs.size) FROM blobs
    JOIN zones AS stored ON stored.id = blobs.zone WHERE stored.space = spaces.id
  ), 0) + COALESCE((
    SELECT SUM(asset_uploads.size) FROM asset_uploads
    JOIN zones AS reserved ON reserved.id = asset_uploads.zone
    WHERE reserved.space = spaces.id AND asset_uploads.expires > ?
      AND (asset_uploads.zone != zones.id OR asset_uploads.hash != ?)
      AND NOT EXISTS (
        SELECT 1 FROM blobs WHERE zone = asset_uploads.zone AND hash = asset_uploads.hash
      )
  ), 0) <= max(users.quota, ?)
`;

const unreferencedObject = `
  NOT EXISTS (SELECT 1 FROM blobs WHERE blobs.storage_key = asset_objects.key)
  AND NOT EXISTS (SELECT 1 FROM asset_parts WHERE asset_parts.storage_key = asset_objects.key)
  AND NOT EXISTS (SELECT 1 FROM asset_assemblies WHERE asset_assemblies.key = asset_objects.key)
`;

function parseHash(value: string) {
  requireThat(hashInput.safeParse(value).success, 400, 'invalid_hash');
  return value;
}

function legacyKey(zone: string, hash: string) {
  return `${zone}/${hash}`;
}

async function readBytes(request: Request, limit: number) {
  const declared = request.headers.get('content-length');
  requireThat(declared === null || Number(declared) <= limit, 413, 'asset_too_large');
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        requireThat(false, 413, 'asset_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body.buffer;
}

// Inclusive HTTP ranges become half-open intervals for the storage adapter.
function range(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2]) || !size) return;
  const a = Number(match[1]),
    b = Number(match[2]);
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return;
  const start = match[1] ? a : Math.max(0, size - b);
  const end = match[1] && match[2] ? Math.min(b + 1, size) : size;
  if (start >= end) return;
  return { start, end };
}

async function removeUnused({ db, storage }: Pick<Platform, 'db' | 'storage'>, key: string) {
  const [unused] = await db.all<{ key: string }>(
    `SELECT key FROM asset_objects WHERE key = ? AND expires <= ? AND ${unreferencedObject}`,
    key,
    Date.now(),
  );
  if (!unused) return;
  try {
    await storage.delete(key);
  } catch {
    // Keep the key for the next cleanup pass when storage is available again.
    return;
  }
  await db.run(`DELETE FROM asset_objects WHERE key = ? AND ${unreferencedObject}`, key);
}

/** Removes a file that no record or earlier version names any more. False when one still does. */
export async function removeAsset(
  platform: Pick<Platform, 'db' | 'storage'>,
  zone: string,
  hash: string,
) {
  const { db, storage } = platform;
  const [asset] = await db.all<Pick<Asset, 'storage_key'>>(
    'SELECT storage_key FROM blobs WHERE zone = ? AND hash = ?',
    zone,
    hash,
  );
  if (!asset) return true;
  const removed = await db.run(
    `DELETE FROM blobs WHERE zone = ? AND hash = ? AND storage_key IS ?
       AND NOT EXISTS (
         SELECT 1 FROM records WHERE zone = blobs.zone AND json_extract(doc, '$.payload.assetId') = blobs.hash
       )
       AND NOT EXISTS (
         SELECT 1 FROM changes WHERE zone = blobs.zone AND json_extract(doc, '$.payload.assetId') = blobs.hash
       )`,
    zone,
    hash,
    asset.storage_key,
  );
  if (!removed) return false;
  if (asset.storage_key === null) await storage.delete(legacyKey(zone, hash));
  else await removeUnused(platform, asset.storage_key);
  return true;
}

type Files = Pick<Platform, 'db' | 'storage'>;

async function findAsset(db: DB, zone: string, hash: string) {
  const [asset] = await db.all<Asset>(
    'SELECT hash, size, storage_key FROM blobs WHERE zone = ? AND hash = ?',
    zone,
    hash,
  );
  return asset;
}

// Only retire objects after their last database reference disappears. Work in bounded pages
// so that cleanup of a long film never exhausts a Worker's request budget.
export async function collectUploads({ db, storage }: Files) {
  if (!storage.multipart) return;
  const now = Date.now();
  await db.run('DELETE FROM asset_uploads WHERE expires<=?', now);
  const rows = await db.all<{ key: string }>(
    `SELECT key FROM asset_objects WHERE expires<=? AND ${unreferencedObject} LIMIT ?`,
    now,
    storage.deleteMany ? 300 : 12,
  );
  if (!rows.length) return;
  const keys = rows.map((row) => row.key);
  const gone: string[] = [];
  if (storage.deleteMany) {
    await storage.deleteMany(keys);
    gone.push(...keys);
  } else {
    for (const key of keys)
      try {
        await storage.delete(key);
        gone.push(key);
      } catch {
        /* retry later */
      }
  }
  if (gone.length)
    await db.run(
      `DELETE FROM asset_objects WHERE key IN (SELECT value FROM json_each(?)) AND ${unreferencedObject}`,
      JSON.stringify(gone),
    );
}

async function cleanup(files: Files, zone: string) {
  const { db } = files;
  const now = Date.now();
  await db.run('DELETE FROM asset_uploads WHERE zone = ? AND expires <= ?', zone, now);
  const unused = await db.all<{ key: string }>(
    `SELECT key FROM asset_objects WHERE zone = ? AND expires <= ? AND ${unreferencedObject}
     ORDER BY expires LIMIT 16`,
    zone,
    now,
  );
  for (const { key } of unused) await removeUnused(files, key);
}

async function withObject(
  files: Files,
  zone: string,
  hash: string,
  write: (key: string) => Promise<void>,
  commit: (key: string) => Promise<void>,
) {
  const { db } = files;
  const key = `assets/${zone}/${hash}/${random()}`;
  const reserved = await db.run(
    `INSERT INTO asset_objects(key, zone, expires, pending) SELECT ?, zones.id, ?, 1 ${owner}`,
    key,
    Date.now() + writeLease,
    zone,
  );
  requireThat(reserved, 409, 'asset_write_unavailable');
  try {
    await write(key);
    await commit(key);
  } finally {
    await db.run(
      'UPDATE asset_objects SET pending = 0, expires = ? WHERE key = ?',
      Date.now(),
      key,
    );
    await removeUnused(files, key);
  }
}

/** Keeps a small file whole, within the quota of whoever owns the zone. The hash must be its own. */
async function storeAsset(
  platform: Platform,
  zone: string,
  hash: string,
  body: ArrayBuffer,
  { guard, check }: { guard: Statement; check?: () => Promise<void> },
) {
  const { db, storage } = platform;
  const quota = await quotaOfZone(platform, zone);
  const [available] = await db.all<{ id: string }>(
    `SELECT zones.id ${owner} ${withinQuota}`,
    zone,
    body.byteLength,
    Date.now(),
    hash,
    quota,
  );
  requireThat(available, 413, 'quota_exceeded');
  await withObject(
    platform,
    zone,
    hash,
    (key) => storage.put(key, body, 'original'),
    async (key) => {
      const now = Date.now();
      const [condition, ...args] = guard;
      await db.run(
        `INSERT INTO blobs(zone, hash, size, created, storage_key)
         SELECT zones.id, ?, ?, ?, ? ${owner} ${withinQuota}
           AND EXISTS (SELECT 1 FROM asset_objects WHERE key = ? AND expires > ?)
           AND ${condition}
         ON CONFLICT(zone, hash) DO NOTHING`,
        hash,
        body.byteLength,
        now,
        key,
        zone,
        body.byteLength,
        now,
        hash,
        quota,
        key,
        now,
        ...args,
      );
      await check?.();
      requireThat(await findAsset(db, zone, hash), 413, 'quota_exceeded');
    },
  );
}

/** Puts a file that the server has itself into a zone, unless it is there. */
export async function giveAsset(platform: Platform, zone: string, hash: string, body: ArrayBuffer) {
  if (await findAsset(platform.db, zone, hash)) return;
  await storeAsset(platform, zone, hash, body, { guard: ['1'] });
}

/** Reads a file that the server needs itself, or nothing when it is larger than `limit`. */
export async function takeAsset(platform: Platform, zone: string, hash: string, limit: number) {
  const asset = await findAsset(platform.db, zone, hash);
  if (!asset || asset.size > limit) return;
  const body = await platform.storage.get(asset.storage_key ?? legacyKey(zone, hash));
  requireThat(body && (await digest(body)) === hash, 500, 'asset_corrupt');
  return body;
}

function partCount(size: number) {
  return Math.ceil(size / partSize);
}

export async function readAsset(
  { db, storage }: Platform,
  zone: string,
  hash: string,
  request: Request,
  known?: Asset,
) {
  const streaming = !!(storage.streams || (storage.multipart && storage.range));
  const asset = known ?? (await findAsset(db, zone, hash));
  requireThat(asset, 404, 'asset_not_found');
  const { size } = asset;
  const etag = '"sha256-' + hash + '"';
  const headers = new Headers({
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Accept-Ranges': streaming ? 'bytes' : 'none',
    ETag: etag,
  });
  const condition = request.headers.get('if-range');
  const raw = condition && condition !== etag ? null : request.headers.get('range');
  if (raw !== null) requireThat(streaming, 501, 'asset_range_unsupported');
  const slice = raw === null ? { start: 0, end: size } : range(raw, size);
  if (!slice) {
    headers.set('Content-Range', 'bytes */' + size);
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = slice;
  if (raw !== null) headers.set('Content-Range', `bytes ${start}-${end - 1}/${size}`);
  headers.set('Content-Length', String(end - start));
  const init = { status: raw === null ? 200 : 206, headers };
  if (request.method === 'HEAD') return new Response(null, init);
  const key = asset.storage_key ?? legacyKey(zone, hash);
  if (size > maxBytes || (raw !== null && storage.streams)) {
    requireThat(streaming && size <= streamLimit, 501, 'asset_streaming_unsupported');
    const stream =
      storage.range && size > maxBytes
        ? await verifiedRange(db, storage, zone, key, asset, start, end, request.signal)
        : await storage.streams!.openVerified(key, asset, start, end, request.signal);
    if (!stream) requireThat(await findAsset(db, zone, hash), 404, 'asset_not_found');
    requireThat(stream, 500, 'asset_corrupt');
    return new Response(stream, init);
  }
  const body = await storage.get(key);
  if (body === null) requireThat(await findAsset(db, zone, hash), 404, 'asset_not_found');
  requireThat(
    body !== null && body.byteLength === size && (await digest(body)) === hash,
    500,
    'asset_corrupt',
  );
  return new Response(new Uint8Array(body, start, end - start), init);
}

export function assetRoutes(app: CloudApp, platform: Platform) {
  const { db, storage } = platform;
  const streaming = !!(storage.streams || (storage.multipart && storage.range));
  const multipartMaxBytes = streaming ? streamLimit : maxBytes;
  app.get('/v1/assets/capabilities', (c) =>
    c.json({
      directMaxBytes: maxBytes,
      multipartMaxBytes,
      partSize,
      range: streaming,
      streaming,
    }),
  );

  // Integrity verification may take longer than the remaining life of a grant.
  // Close any open file handle before returning the authorization failure.
  async function release(response: Response, check: () => Promise<unknown>) {
    try {
      await check();
      return response;
    } catch (error) {
      await response.body?.cancel().catch(() => {});
      throw error;
    }
  }

  async function getUpload(zone: string, uploadId: string) {
    const [upload] = await db.all<Upload>(
      'SELECT id, hash, size, expires FROM asset_uploads WHERE zone = ? AND id = ? AND expires > ?',
      zone,
      uploadId,
      Date.now(),
    );
    requireThat(upload, 404, 'upload_not_found');
    return upload;
  }

  async function getParts(uploadId: string) {
    return db.all<Part>(
      'SELECT part, hash, storage_key FROM asset_parts WHERE upload = ? ORDER BY part',
      uploadId,
    );
  }

  async function describeUpload(upload: Upload) {
    return {
      id: upload.id,
      hash: upload.hash,
      size: upload.size,
      partSize,
      parts: (
        await db.all<{ part: number }>(
          'SELECT part FROM asset_parts WHERE upload=? ORDER BY part',
          upload.id,
        )
      ).map(({ part }) => part),
      expiresAt: new Date(upload.expires).toISOString(),
    };
  }

  app.get('/v1/assets', async (c) => {
    const after = c.req.query('after');
    const rows = await db.all<Pick<Asset, 'hash' | 'size'>>(
      'SELECT hash, size FROM blobs WHERE zone = ? AND hash > ? ORDER BY hash LIMIT ?',
      c.get('principal').zoneId,
      after === undefined ? '' : parseHash(after),
      pageSize + 1,
    );
    const items = rows.slice(0, pageSize);
    return c.json({ items, next: rows.length > pageSize ? items.at(-1)?.hash : undefined });
  });

  app.post('/v1/assets/uploads', async (c) => {
    const zone = c.get('principal').zoneId;
    const body = await readBytes(c.req.raw, 1024);
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(body));
    } catch {
      requireThat(false, 400, 'invalid_upload');
    }
    const input = uploadInput.safeParse(raw);
    requireThat(input.success, 400, 'invalid_upload');
    const { hash, size } = input.data;
    requireThat(size <= multipartMaxBytes, 413, 'asset_too_large');
    await cleanup(platform, zone);
    const quota = await quotaOfZone(platform, zone);
    const now = Date.now();
    await db.run(
      `INSERT INTO asset_uploads(id, zone, hash, size, expires)
       SELECT ?, zones.id, ?, ?, ? ${owner} ${withinQuota}
         AND NOT EXISTS (SELECT 1 FROM blobs WHERE zone = zones.id AND hash = ?)
       ON CONFLICT(zone, hash) DO NOTHING`,
      id(),
      hash,
      size,
      now + day,
      zone,
      size,
      now,
      hash,
      quota,
      hash,
    );
    const [upload] = await db.all<Upload>(
      'SELECT id, hash, size, expires FROM asset_uploads WHERE zone = ? AND hash = ? AND expires > ?',
      zone,
      hash,
      now,
    );
    const asset = await findAsset(db, zone, hash);
    if (asset) {
      requireThat(asset.size === size, 409, 'upload_size_conflict');
      return c.json({ hash: asset.hash, size: asset.size, complete: true });
    }
    requireThat(upload, 413, 'quota_exceeded');
    requireThat(upload.size === size, 409, 'upload_size_conflict');
    return c.json(await describeUpload(upload), 201);
  });

  app.get('/v1/assets/uploads/:id', async (c) => {
    const upload = await getUpload(c.get('principal').zoneId, c.req.param('id'));
    return c.json(await describeUpload(upload));
  });

  app.put('/v1/assets/uploads/:id/parts/:part', async (c) => {
    const zone = c.get('principal').zoneId;
    const upload = await getUpload(zone, c.req.param('id'));
    requireThat(upload.size <= multipartMaxBytes, 413, 'asset_too_large');
    const value = c.req.param('part');
    const part = Number(value);
    requireThat(/^[1-9][0-9]*$/.test(value) && part <= partCount(upload.size), 400, 'invalid_part');
    const size = Math.min(partSize, upload.size - (part - 1) * partSize);
    const body = await readBytes(c.req.raw, size);
    requireThat(body.byteLength === size, 400, 'invalid_part_size');
    const hash = await digest(body);
    const declaredHash = c.req.header('x-part-sha256');
    if (declaredHash !== undefined)
      requireThat(parseHash(declaredHash) === hash, 422, 'part_hash_mismatch');
    await withObject(
      platform,
      zone,
      hash,
      (key) => storage.put(key, body),
      async (key) => {
        const now = Date.now();
        await db.run(
          `INSERT INTO asset_parts(upload, part, hash, storage_key)
         SELECT asset_uploads.id, ?, ?, ? FROM asset_uploads
         JOIN asset_objects ON asset_objects.key = ? AND asset_objects.expires > ?
         WHERE asset_uploads.id = ? AND asset_uploads.zone = ? AND asset_uploads.expires > ?
         ON CONFLICT(upload, part) DO NOTHING`,
          part,
          hash,
          key,
          key,
          now,
          upload.id,
          zone,
          now,
        );
        const [existing] = await db.all<{ hash: string }>(
          'SELECT hash FROM asset_parts WHERE upload = ? AND part = ?',
          upload.id,
          part,
        );
        requireThat(existing, 404, 'upload_not_found');
        requireThat(existing.hash === hash, 409, 'part_conflict');
      },
    );
    return c.json({ part, hash });
  });

  app.post('/v1/assets/uploads/:id/complete', async (c) => {
    const zone = c.get('principal').zoneId;
    const upload = await getUpload(zone, c.req.param('id'));
    requireThat(upload.size <= multipartMaxBytes, 413, 'asset_too_large');
    if (storage.multipart && upload.size > maxBytes) {
      const [{ n } = { n: 0 }] = await db.all<{ n: number }>(
        'SELECT COUNT(*) AS n FROM asset_parts WHERE upload=?',
        upload.id,
      );
      requireThat(n === partCount(upload.size), 409, 'upload_incomplete');
      const step = await finishCloud(db, storage, zone, upload, c.req.raw.signal);
      if (step.received < n) return c.json(step, 202);
      await collectUploads(platform).catch(() => {});
      return c.json({ hash: upload.hash, size: upload.size });
    }
    const parts = await getParts(upload.id);
    requireThat(parts.length === partCount(upload.size), 409, 'upload_incomplete');
    async function* verifiedParts() {
      for (const [index, part] of parts.entries()) {
        if (c.req.raw.signal?.aborted) throw Error('upload_cancelled');
        const expected = Math.min(partSize, upload.size - index * partSize);
        const body = await storage.get(part.storage_key);
        requireThat(
          part.part === index + 1 &&
            body &&
            body.byteLength === expected &&
            (await digest(body)) === part.hash,
          409,
          'invalid_part',
        );
        yield new Uint8Array(body);
      }
    }
    async function assemble(key: string) {
      if (storage.streams) {
        requireThat(
          await storage.streams.assemble(key, verifiedParts(), upload),
          422,
          'hash_mismatch',
        );
      } else {
        const bytes = new Uint8Array(upload.size);
        let offset = 0;
        for await (const body of verifiedParts()) {
          bytes.set(body, offset);
          offset += body.length;
        }
        requireThat((await digest(bytes.buffer)) === upload.hash, 422, 'hash_mismatch');
        await storage.put(key, bytes.buffer, 'original');
      }
    }
    await withObject(platform, zone, upload.hash, assemble, async (key) => {
      const now = Date.now();
      await db.run(
        `INSERT INTO blobs(zone, hash, size, created, storage_key)
         SELECT zone, hash, size, ?, ? FROM asset_uploads
         WHERE id = ? AND zone = ? AND expires > ?
           AND EXISTS (SELECT 1 FROM asset_objects WHERE key = ? AND expires > ?)
         ON CONFLICT(zone, hash) DO NOTHING`,
        now,
        key,
        upload.id,
        zone,
        now,
        key,
        now,
      );
      requireThat(await findAsset(db, zone, upload.hash), 404, 'upload_not_found');
      await db.run('DELETE FROM asset_uploads WHERE zone = ? AND id = ?', zone, upload.id);
    });
    if (upload.size > maxBytes)
      for (const part of parts) await removeUnused(platform, part.storage_key);
    await cleanup(platform, zone);
    return c.json({ hash: upload.hash, size: upload.size });
  });

  app.delete('/v1/assets/uploads/:id', async (c) => {
    const zone = c.get('principal').zoneId;
    const uploadId = c.req.param('id');
    if (storage.multipart) {
      const [assembly] = await db.all<{ key: string; state: string }>(
        `SELECT a.key,a.state FROM asset_assemblies a
        JOIN asset_uploads u ON u.id=a.upload WHERE u.zone=? AND u.id=? AND a.until_ms<=?`,
        zone,
        uploadId,
        Date.now(),
      );
      if (assembly?.state)
        await storage.multipart
          .abort(assembly.key, (JSON.parse(assembly.state) as { id: string }).id)
          .catch(() => {});
    }
    const parts = storage.streams
      ? await db.all<{ storage_key: string }>(
          `SELECT storage_key FROM asset_parts
      JOIN asset_uploads ON asset_uploads.id=asset_parts.upload WHERE zone=? AND upload=?`,
          zone,
          uploadId,
        )
      : [];
    await db.run('DELETE FROM asset_uploads WHERE zone = ? AND id = ?', zone, uploadId);
    for (const part of parts) await removeUnused(platform, part.storage_key);
    await cleanup(platform, zone);
    return c.body(null, 204);
  });

  app.get('/v1/assets/:hash', async (c) => {
    const p = c.get('principal');
    const hash = parseHash(c.req.param('hash'));
    const receipt = p.app && appAttachment(db, p, hash);
    await receipt?.readable();
    const response = await readAsset(platform, p.zoneId, hash, c.req.raw);
    if (receipt) return release(response, () => receipt.readable());
    // Shared zones are checked at release by the membership middleware.
    if (p.guest) return response;
    return release(response, () => recheckPrincipal(platform, p));
  });

  app.put('/v1/assets/:hash', async (c) => {
    const p = c.get('principal');
    const zone = p.zoneId;
    const hash = parseHash(c.req.param('hash'));
    const receipt = p.app && appAttachment(db, p, hash);
    const member = p.member && sharedGuard(p);
    await receipt?.check();
    const body = await readBytes(c.req.raw, maxBytes);
    requireThat((await digest(body)) === hash, 422, 'hash_mismatch');
    if (!receipt) await cleanup(platform, zone);
    const asset = await findAsset(db, zone, hash);
    if (asset) {
      if (member) await recheckShared(platform, p, true);
      await receipt?.remember();
      return c.json({ hash, size: asset.size }, receipt ? 201 : 200);
    }
    await storeAsset(platform, zone, hash, body, {
      guard: member || (receipt && [receipt.guard, ...receipt.args]) || ['1'],
      async check() {
        if (member) await recheckShared(platform, p, true);
        await receipt?.check();
      },
    });
    if (receipt) await receipt.remember();
    else {
      await db.run('DELETE FROM asset_uploads WHERE zone = ? AND hash = ?', zone, hash);
      await cleanup(platform, zone);
    }
    return c.json({ hash, size: body.byteLength }, 201);
  });

  app.delete('/v1/assets/:hash', async (c) => {
    const removed = await removeAsset(
      { db, storage },
      c.get('principal').zoneId,
      parseHash(c.req.param('hash')),
    );
    requireThat(removed, 409, 'asset_in_use');
    return c.body(null, 204);
  });

  // A host has no image decoder that runs everywhere, so a client that can show the picture makes
  // the small copy. The first one stays, because the original never changes either.
  app.get('/v1/assets/:hash/thumbnail', async (c) => {
    const hash = parseHash(c.req.param('hash'));
    const [thumbnail] = await db.all<{ type: string; data: string }>(
      'SELECT type,data FROM thumbnails WHERE zone=? AND hash=?',
      c.get('principal').zoneId,
      hash,
    );
    requireThat(thumbnail, 404, 'thumbnail_not_found');
    return photoResponse(c, { id: hash, ...thumbnail });
  });

  app.put('/v1/assets/:hash/thumbnail', async (c) => {
    const zone = c.get('principal').zoneId;
    const hash = parseHash(c.req.param('hash'));
    const data = new Uint8Array(await readBytes(c.req.raw, thumbnailLimit));
    const type = photoType(data);
    requireThat(type, 415, 'unsupported_photo');
    const asset = await findAsset(db, zone, hash);
    requireThat(asset, 404, 'asset_not_found');
    // It takes no quota, so it must not hold more than the original that does.
    requireThat(data.length < asset.size, 422, 'thumbnail_too_large');
    await db.run(
      `INSERT INTO thumbnails(zone,hash,type,data) SELECT zone,hash,?,? FROM blobs
       WHERE zone=? AND hash=? ON CONFLICT(zone,hash) DO NOTHING`,
      type,
      encode(data),
      zone,
      hash,
    );
    return c.body(null, 204);
  });

  app.post('/v1/assets/:hash/downloads', async (c) => {
    const p = c.get('principal');
    const zone = p.zoneId;
    const hash = parseHash(c.req.param('hash'));
    const token = random();
    const now = Date.now();
    const expires = now + downloadLifetime;
    await db.run('DELETE FROM downloads WHERE zone = ? AND expires <= ?', zone, now);
    const inserted = await db.run(
      `INSERT INTO downloads(token, zone, hash, expires)
       SELECT ?, b.zone, b.hash, ? FROM blobs b JOIN zones z ON z.id=b.zone
       JOIN spaces s ON s.id=z.space JOIN users u ON u.id=s.owner JOIN sessions a ON a.user=u.id
       WHERE b.zone=? AND b.hash=? AND u.deleting=0 AND a.token=? AND a.user=?
         AND a.scope IN ('session','write') AND (a.zone IS NULL OR a.zone=b.zone)
         AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000`,
      await digest(token),
      expires,
      zone,
      hash,
      p.token,
      p.user,
    );
    if (!inserted) await recheckPrincipal(platform, p);
    requireThat(inserted, 404, 'asset_not_found');
    return c.json({ url: `/download/${token}`, expiresAt: new Date(expires).toISOString() }, 201);
  });

  app.get('/download/:token', async (c) => {
    const token = c.req.param('token');
    requireThat(hashInput.safeParse(token).success, 404, 'download_not_found');
    const key = await digest(token);
    const current = async () => {
      const [asset] = await db.all<Asset & { zone: string }>(
        `SELECT b.zone,b.hash,b.size,b.storage_key FROM downloads d
         JOIN blobs b ON b.zone=d.zone AND b.hash=d.hash
         JOIN zones z ON z.id=d.zone JOIN spaces s ON s.id=z.space JOIN users u ON u.id=s.owner
         WHERE d.token=? AND d.expires>unixepoch('subsec')*1000 AND u.deleting=0`,
        key,
      );
      requireThat(asset, 404, 'download_not_found');
      return asset;
    };
    const asset = await current();
    const response = await readAsset(platform, asset.zone, asset.hash, c.req.raw, asset);
    const playback = c.req.query('play');
    if (
      playback &&
      ['video/mp4', 'video/quicktime', 'video/webm', 'video/ogg', 'video/3gpp'].includes(playback)
    ) {
      response.headers.set('Content-Type', playback);
      response.headers.set('Content-Disposition', 'inline');
      response.headers.set(
        'Content-Security-Policy',
        "sandbox; default-src 'none'; media-src 'self'",
      );
    }
    return release(response, current);
  });
}
