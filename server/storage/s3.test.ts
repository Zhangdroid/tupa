import { expect, it } from 'vite-plus/test';
import { s3 } from './s3';

const bucket = {
  TUPA_S3_BUCKET: 'fixture',
  TUPA_S3_REGION: 'us-east-005',
  TUPA_S3_ACCESS_KEY_ID: 'fixture',
  TUPA_S3_SECRET_ACCESS_KEY: 'fixture',
};

it('holds as much as the owner allows, since a bucket cannot say how much room it has', async () => {
  const b2 = s3({ ...bucket, TUPA_OBJECTS: 'b2' });
  expect(b2.name).toBe('Backblaze B2');
  expect(await b2.limit?.(0)).toBe(9e9);
  expect(await s3({ ...bucket, TUPA_OBJECTS: 'b2', TUPA_FILES_LIMIT_GB: '200' }).limit?.(0)).toBe(
    200e9,
  );
  expect(await s3({ ...bucket, TUPA_OBJECTS: 's3', TUPA_FILES_LIMIT_GB: '50' }).limit?.(0)).toBe(
    50e9,
  );
  expect(s3({ ...bucket, TUPA_OBJECTS: 's3' }).limit).toBeUndefined();
  for (const wrong of ['0', '-1', '1.5', '1e9', 'lots'])
    expect(() => s3({ ...bucket, TUPA_OBJECTS: 'b2', TUPA_FILES_LIMIT_GB: wrong })).toThrow(
      'TUPA_FILES_LIMIT_GB',
    );
});

it('uses the OVH region and reserves low frequency storage for final objects', async () => {
  const calls: Request[] = [];
  const adapter = s3(
    { ...bucket, TUPA_OBJECTS: 'ovh', TUPA_S3_REGION: 'gra', TUPA_S3_STORAGE_CLASS: 'STANDARD_IA' },
    async (input) => {
      const req = input as Request;
      calls.push(req);
      if (req.method === 'POST' && req.url.includes('uploads='))
        return new Response('<UploadId>version+/=</UploadId>');
      if (req.method === 'POST') return new Response('<Error><Code>InternalError</Code></Error>');
      if (req.method === 'GET') return new Response('incorrectly returned the whole object');
      return new Response(null, { headers: { etag: '"part"' } });
    },
  );
  const key = 'assets/' + 'a'.repeat(36) + '/' + 'b'.repeat(64);
  const native = adapter.storage.multipart!;
  await adapter.storage.put(key, new ArrayBuffer(1));
  const id = await native.start(key);
  expect(id).toBe('version+/=');
  expect(calls[0]!.headers.has('x-amz-storage-class')).toBe(false);
  expect(calls[1]!.headers.get('x-amz-storage-class')).toBe('STANDARD_IA');
  expect(new URL(calls[1]!.url).host).toBe('s3.gra.io.cloud.ovh.net');
  const tag = await native.part(key, id, 1, new Uint8Array(5));
  expect(new URL(calls[2]!.url).searchParams.get('uploadId')).toBe(id);
  await expect(native.complete(key, id, [tag])).rejects.toThrow('multipart_completion_failed');
  await native.abort(key, id);
  await adapter.storage.put(key, new ArrayBuffer(1), 'original');
  expect(calls.at(-1)!.headers.get('x-amz-storage-class')).toBe('STANDARD_IA');
  await expect(adapter.storage.range!(key, 12, 0, 4, new AbortController().signal)).rejects.toThrow(
    'invalid_range_response',
  );
});
