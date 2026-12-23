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
