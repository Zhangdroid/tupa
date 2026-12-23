// Write, read and erase one small made-up file in the configured S3-compatible bucket.
import { randomBytes, randomUUID } from 'node:crypto';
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    await checkFiles(environment());
    console.log('Files: a test file was written, read and erased in the bucket.');
  } catch (error) {
    console.error(
      error.message === 's3_not_configured'
        ? 'Files are kept by the host. Set TUPA_OBJECTS to s3 or b2 to use a bucket.'
        : error.message,
    );
    process.exit(1);
  }
