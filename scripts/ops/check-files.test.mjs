import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFiles } from './check-files.mjs';

const env = {
  TUPA_OBJECTS: 'b2',
  TUPA_S3_BUCKET: 'private-test-bucket',
  TUPA_S3_REGION: 'us-east-005',
  TUPA_S3_ACCESS_KEY_ID: 'fixture',
  TUPA_S3_SECRET_ACCESS_KEY: 'fixture-storage-secret',
};
function bucket(refuse) {
  const files = new Map();
  const seen = [];
  const send = async (request) => {
    seen.push(request.method + ' ' + new URL(request.url).host);
    if (request.method === refuse) return new Response(null, { status: 403 });
    if (request.method === 'PUT') files.set(request.url, await request.arrayBuffer());
    if (request.method === 'DELETE') files.delete(request.url);
    if (request.method !== 'GET') return new Response(null, { status: 200 });
    const file = files.get(request.url);
    return new Response(file ?? null, { status: file ? 200 : 404 });
  };
  return { files, seen, send };
}

await test('a working bucket keeps nothing of the test file', async () => {
  const b = bucket();
  await checkFiles(env, b.send);
  assert.equal(b.files.size, 0);
  assert.deepEqual(
    b.seen,
    ['PUT', 'GET', 'DELETE', 'GET'].map((m) => m + ' s3.us-east-005.backblazeb2.com'),
  );
});
await test('a key that may not do everything is refused without showing it', async () => {
  for (const [method, word] of [
    ['PUT', 'write'],
    ['GET', 'read'],
    ['DELETE', 'erase'],
  ]) {
    const b = bucket(method);
    await assert.rejects(checkFiles(env, b.send), (error) => {
      assert.match(error.message, new RegExp('Could not ' + word));
      assert.doesNotMatch(error.message, /fixture/);
      return true;
    });
    if (method === 'GET') assert.equal(b.files.size, 0);
  }
});
