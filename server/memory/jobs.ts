import { backgroundCapacity } from '../jobs/admission';
import { bringLooks } from '../sharing/looks';
import { captureOne } from './personal';
import { scheduleIndexBatch } from '../jobs/reindex';
import { maxBytes } from '../assets/limits';
import type { CloudRecord } from '@tupa/schemas';
import { digest, random, type Platform, type Statement } from '../core/platform';
import { keepServerProblem } from '../core/problems';
import { documentParts } from './documents';
import { coordinatePart } from './regions';
import { declaredType } from '../apps/declarations';
import { eventFacts } from './events';
import { recordParts, tokens, windowText, type Part } from './terms';
import type { Engine } from './engine';

interface Job {
  zone: string;
  id: string;
  op: string;
  lease: string;
  attempts: number;
}
const guard = 'EXISTS(SELECT 1 FROM memory_jobs WHERE zone=? AND id=? AND op=? AND lease=?)';
function base64(buffer: ArrayBuffer) {
  const data = new Uint8Array(buffer);
  let value = '';
  for (let i = 0; i < data.length; i += 16384)
    value += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(value);
}
async function media(platform: Platform, engine: Engine, record: CloudRecord, parts: Part[]) {
  const reader = platform.memory?.media;
  const { type, payload: p, zoneId } = record;
  const hash = p.assetId;
  if (typeof hash !== 'string' || !['tupa.photo', 'tupa.video', 'tupa.audio'].includes(type))
    return {};
  const photo = type === 'tupa.photo',
    video = type === 'tupa.video';
  const vision = (engine.has('ocr') || engine.has('vision')) && (photo || video);
  const speech = engine.has('transcribe') && !photo;
  if (!vision && !speech && !(photo && reader)) return {};
  const [asset] = await platform.db.all<{ storage_key: string | null; size: number }>(
    'SELECT storage_key,size FROM blobs WHERE zone=? AND hash=?',
    zoneId,
    hash,
  );
  if (!asset) throw Error('missing_asset');
  if (asset.size > maxBytes) return { skipped: 'large_asset' };
  const bytes = await platform.storage.get(asset.storage_key ?? zoneId + '/' + hash);
  if (!bytes || bytes.byteLength !== asset.size || (await digest(bytes)) !== hash)
    throw Error('invalid_asset');
  let partial = false,
    limited = false;
  async function attempt<T>(run: () => Promise<T>) {
    try {
      return await run();
    } catch {
      partial = true;
      return;
    }
  }
  // Keep the first anchor stable for issued evidence. Every later match
  // needs its own visible, source-pinned excerpt instead of an invisible tail.
  function windows(limit: number) {
    let remaining = limit;
    return (anchor: string, text?: string) => {
      if (!text) return;
      for (let i = 0; i < text.length; i += 1100) {
        if (!remaining) {
          limited = true;
          return;
        }
        parts.push({
          anchor: i ? anchor + ':window:' + i / 1100 : anchor,
          excerpt: windowText(text, i, 1200),
        });
        remaining--;
        if (i + 1200 >= text.length) return;
      }
    };
  }
  const visual = windows(60),
    spoken = windows(26);
  const meta = photo && reader ? await attempt(() => reader.metadata(bytes)) : undefined;
  if (meta?.captured) visual('exif', meta.captured);
  async function describe(mime: string, data: string, anchor: string) {
    const text = engine.has('ocr')
      ? (await attempt(() => engine.run('ocr', { mime, data })))?.ocr
      : undefined;
    visual(anchor + ':ocr', text);
    // Failed or unavailable OCR must never trigger a fallback network request.
    if (engine.ocrFirst && text?.trim() !== '') return;
    if (!engine.has('vision')) return;
    const result = await attempt(() => engine.run('vision', { mime, data }));
    visual(anchor + ':visualText', result?.ocr);
    visual(anchor + ':tags', result?.tags?.join(', '));
    visual(anchor + ':caption', result?.caption);
  }
  if (vision && photo) {
    const head = new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength));
    await describe(
      head[0] === 137 ? 'image/png' : head[0] === 82 ? 'image/webp' : 'image/jpeg',
      base64(bytes),
      'image',
    );
  }
  if (vision && video) {
    const frames = reader ? await attempt(() => reader.frames(bytes)) : undefined;
    if (!frames?.length) partial = true;
    else if (frames.length > 6) limited = true;
    const seen = new Set<number>();
    for (const frame of frames?.slice(0, 6) ?? []) {
      if (!Number.isFinite(frame.seconds) || frame.seconds < 0 || seen.has(frame.seconds)) {
        limited = true;
        continue;
      }
      seen.add(frame.seconds);
      await describe('image/jpeg', frame.data, 'frame:' + frame.seconds);
    }
  }
  if (speech) {
    const data = video
      ? reader
        ? await attempt(() => reader.audio(bytes))
        : undefined
      : base64(bytes);
    if (data) {
      const result = await attempt(() =>
        engine.run('transcribe', { mime: video ? 'audio/wav' : (p.mime ?? 'audio/wav'), data }),
      );
      if (result?.segments?.length) {
        for (const [i, s] of result.segments.entries())
          spoken('audio:' + s.seconds + ':' + i, s.text);
      } else spoken('transcript', result?.text);
    } else partial = true;
  }
  return {
    ...meta,
    ...(partial ? { mediaPartial: true } : {}),
    ...(limited ? { skipped: 'media_limit' } : {}),
  };
}

async function project(platform: Platform, job: Job) {
  const { db, memory } = platform;
  if (!memory) throw Error('unavailable');
  const [row] = await db.all<{ doc: string; admin: number }>(
    `SELECT r.doc,u.admin FROM records r JOIN zones z ON z.id=r.zone JOIN spaces s ON z.space=s.id JOIN users u ON u.id=s.owner
 WHERE r.zone=? AND r.id=? AND r.op=? AND r.deleted=0 AND u.deleting=0`,
    job.zone,
    job.id,
    job.op,
  );
  if (!row) return;
  const record = JSON.parse(row.doc) as CloudRecord;
  const match = [job.zone, job.id, job.op, job.lease] as const;
  const engine = memory.forZone(job.zone, row.admin === 1, {
    db,
    type: record.type,
    job,
    live: [
      `SELECT 1 FROM zones z JOIN spaces s ON s.id=z.space JOIN users u ON u.id=s.owner
       WHERE z.id=? AND u.admin=1 AND u.deleting=0 AND ` + guard,
      job.zone,
      ...match,
    ],
  });
  // Retain prior scalar anchors for existing evidence. Geometry must not
  // consume the passage budget or enter the embedding request.
  const regionalPlace = record.type === 'tupa.place' && record.payload.regionV1 !== undefined;
  const { parts, truncated } = recordParts(
    regionalPlace ? { ...record.payload, regionV1: null } : record.payload,
  );
  const declared = await declaredType(db, job.zone, record.type);
  const facts = eventFacts(record, memory.zone, declared);
  const title = declared?.title && record.payload[declared.title];
  let issue: 'media' | 'embedding' | 'media_and_embedding' | undefined;
  const meta = await media(platform, engine, record, parts).catch(() => {
    issue = 'media';
    return {};
  });
  if ('mediaPartial' in meta) issue = 'media';
  if (!regionalPlace && engine.has('embed') && parts.length) {
    // Bound inference work. Prefer visual evidence over file identifiers and short scalar fields.
    const ordered = parts
      .filter((p) => !p.anchor.startsWith('payload.location.'))
      .sort(
        (a, b) =>
          Number(a.anchor.startsWith('payload')) - Number(b.anchor.startsWith('payload')) ||
          b.excerpt.length - a.excerpt.length,
      );
    for (const part of ordered.slice(0, 6)) {
      try {
        part.vector = (await engine.run('embed', { text: part.excerpt })).vector;
      } catch {
        issue = issue ? 'media_and_embedding' : 'embedding';
        break;
      }
    }
  }
  // File contents are private local full text and never sent for embedding.
  const document = await documentParts(platform, record, parts, engine.scan);
  const metadata = { ...meta, ...document, ...(truncated ? { skipped: 'field_limit' } : {}) };
  const coordinates = coordinatePart(record.payload.location, 'latitude' in meta ? meta : {});
  if (coordinates) parts.push(coordinates);
  const batch: Statement[] = [
    ['DELETE FROM memory_docs WHERE zone=? AND id=? AND ' + guard, job.zone, job.id, ...match],
    [
      `INSERT INTO memory_docs(zone,id,op,series,changed,start,status,details,index_version)
 SELECT ?,?,?,?,?,?,?,?,2 WHERE ` + guard,
      job.zone,
      job.id,
      job.op,
      facts.series ?? null,
      facts.changed,
      facts.start ?? null,
      facts.status ?? null,
      JSON.stringify({
        event: facts.event,
        ...(typeof title === 'string' && title ? { title: title.slice(0, 240) } : {}),
        metadata,
        issue: engine.deferred() ? 'budget' : issue,
        partial: !!engine.deferred() || !!issue || 'skipped' in metadata,
      }),
      ...match,
    ],
  ];
  // Bounded JSON batches keep long documents within D1 parameter limits.
  for (let i = 0; i < parts.length; i += 8) {
    const group = parts
      .slice(i, i + 8)
      .map((part) => [
        part.anchor,
        part.excerpt,
        part === coordinates ? '' : tokens(part.excerpt).join(' '),
        part.vector ? engine.space : null,
        part.vector ? JSON.stringify(part.vector) : null,
      ]);
    batch.push([
      `INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector)
 SELECT ?,?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),
 json_extract(value,'$[3]'),json_extract(value,'$[4]') FROM json_each(?) WHERE ` + guard,
      job.zone,
      job.id,
      JSON.stringify(group),
      ...match,
    ]);
  }
  const resumeAt = engine.deferred();
  batch.push(
    resumeAt
      ? [
          'UPDATE memory_jobs SET lease=NULL,due=? WHERE zone=? AND id=? AND op=? AND lease=?',
          resumeAt,
          ...match,
        ]
      : issue
        ? retry(job)
        : ['DELETE FROM memory_jobs WHERE zone=? AND id=? AND op=? AND lease=?', ...match],
  );
  await db.batch(batch);
  return resumeAt ? 'deferred' : issue ? 'partial' : 'complete';
}
function retry(job: Job): Statement {
  return [
    'UPDATE memory_jobs SET lease=NULL,attempts=attempts+1,due=? WHERE zone=? AND id=? AND op=? AND lease=?',
    Date.now() + 30000 * 2 ** job.attempts,
    job.zone,
    job.id,
    job.op,
    job.lease,
  ];
}
export async function processJobs(platform: Platform, limit: number, zone?: string) {
  if (limit > 0) await scheduleIndexBatch(platform.db, zone);
  let deferred = 0,
    processed = 0,
    failed = 0;
  for (let i = 0; i < limit; i++) {
    const now = Date.now();
    const [capacity, ...args] = backgroundCapacity(platform.memory?.maxConcurrentJobs, now);
    const [job] = await platform.db.all<Job>(
      `UPDATE memory_jobs SET lease=?,due=? WHERE rowid=(
 SELECT rowid FROM memory_jobs WHERE attempts<4 AND due<=? ` +
        (zone ? 'AND zone=? ' : '') +
        ` ORDER BY due,rowid LIMIT 1)${capacity}
 RETURNING *`,
      random(),
      now + 600000,
      now,
      ...(zone ? [zone] : []),
      ...args,
    );
    if (!job) break;
    try {
      const state = await project(platform, job);
      if (state === 'complete') processed++;
      else if (state === 'deferred') deferred++;
      else failed++;
    } catch {
      await platform.db.batch([retry(job)]);
      failed++;
    }
  }
  if (limit > 0) await captureOne(platform, zone);
  return { processed, failed, ...(deferred ? { deferred } : {}) };
}
export function startIndexer(platform: Platform) {
  let stopped = false,
    timer: ReturnType<typeof setTimeout>;
  let pending: Promise<void> = Promise.resolve();
  function schedule(delay: number) {
    if (stopped) return;
    timer = setTimeout(() => {
      pending = bringLooks(platform, 8)
        .then(() => processJobs(platform, 4))
        .then(
          (r) => schedule(r.processed ? 50 : 3000),
          (error: unknown) => {
            void keepServerProblem(platform, error, 'scheduled');
            schedule(15000);
          },
        );
    }, delay);
  }
  schedule(250);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await pending;
  };
}
