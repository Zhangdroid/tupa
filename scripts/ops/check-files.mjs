// Write, read and erase one small made-up file in the configured S3-compatible bucket.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { environment } from '../../server/runtime/environment.ts';
import { s3 } from '../../server/storage/s3.ts';

export async function checkFiles(env, send) {
  const { storage } = s3(env, send);
  const key = 'assets/' + randomUUID() + '/' + randomBytes(32).toString('hex');
  const body = randomBytes(32);
  const step = async (name, work) => {
    try {
      return await work();
    } catch {
      throw Error(
        'Could not ' +
          name +
          ' a test file in the bucket. Check the bucket name, the region and what the key may do.',
      );
    }
  };
  await step('write', () => storage.put(key, new Uint8Array(body).buffer));
  let found;
  try {
    found = await step('read', () => storage.get(key));
  } finally {
    await step('erase', () => storage.delete(key));
  }
  if (!found || !body.equals(Buffer.from(found)))
    throw Error('The bucket returned a different file than the one that was written.');
  if (await step('look for', () => storage.get(key)))
    throw Error('The bucket still returns a file after it was erased.');
}

// Explicit opt-in only. These requests can incur retrieval and minimum retention charges.
export async function checkLarge(env, send) {
  const { storage } = s3(env, send);
  const part = randomBytes(16 * 1024 * 1024);
  const tail = randomBytes(7);
  const size = 2 * part.length + tail.length;
  const hash = createHash('sha256').update(part).update(part).update(tail).digest('hex');
  const key = 'assets/' + randomUUID() + '/' + hash + '/' + randomBytes(32).toString('hex');
  const api = storage.multipart;
  let id;
  try {
    id = await api.start(key);
    const tags = [];
    for (const bytes of [part, part, tail])
      tags.push(await api.part(key, id, tags.length + 1, bytes));
    await api.complete(key, id, tags);
    id = undefined;
    const signal = AbortSignal.timeout(120000);
    const stream = await storage.range(key, size, 0, size, signal);
    if (!stream) throw Error('missing_original');
    const actual = createHash('sha256');
    for await (const bytes of stream) actual.update(bytes);
    if (actual.digest('hex') !== hash) throw Error('invalid_original');
    const end = await storage.range(key, size, size - 8, size, signal);
    if (
      !end ||
      !Buffer.from(await new Response(end).arrayBuffer()).equals(
        Buffer.concat([part.subarray(-1), tail]),
      )
    )
      throw Error('invalid_seek');
  } finally {
    if (id) await api.abort(key, id).catch(() => {});
    await storage.delete(key);
  }
  if (await storage.get(key)) throw Error('not_erased');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    if (process.argv.includes('--large')) {
      await checkLarge(environment()).catch(() => {
        throw Error(
          'Multipart upload, verification, seeking or cleanup failed. Check bucket permissions and incomplete uploads.',
        );
      });
    } else await checkFiles(environment());
    console.log('Files: a test file was written, read and erased in the bucket.');
  } catch (error) {
    console.error(
      error.message === 's3_not_configured'
        ? 'Files are kept by the host. Set TUPA_OBJECTS to s3, ovh or b2 to use a bucket.'
        : error.message,
    );
    process.exit(1);
  }
