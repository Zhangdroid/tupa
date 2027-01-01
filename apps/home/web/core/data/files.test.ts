import { TupaClient } from '@tupa/sdk';
import type { InventoryItem } from '@tupa/schemas/inventory';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { readyPicture, releasePictures, thumbnail } from './files';

const item = {
  record: {
    id: '01900000-0000-7000-8000-000000000001',
    zoneId: 'trip',
    type: 'tupa.photo',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '1767225600000-000000-01900000-0000-7000-8000-000000000002',
    updatedBy: 'test',
    schemaVersion: 1,
    clocks: {},
    deleted: false,
    payload: { assetId: 'same' },
  },
  occurred: '2026-01-01T00:00:00Z',
  bytes: 4,
  thumbnail: true,
} satisfies InventoryItem;
const bitmap = () => ({ width: 40, height: 20, close: vi.fn() });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps previews private to one login and releases its object URLs', async () => {
  vi.stubGlobal('createImageBitmap', async () => bitmap());
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  let calls = 0;
  const device = () =>
    new TupaClient('https://example.test', { accessToken: 'first' }, async () => {
      calls++;
      return new Response('tiny');
    });
  const client = device();
  const other = device();
  const first = await thumbnail(client, item);
  expect(first?.ratio).toBe(2);
  expect(await thumbnail(client, item)).toBe(first);
  expect(readyPicture(client, 'trip', 'same')).toBe(first);
  expect(readyPicture(other, 'trip', 'same')).toBeUndefined();
  expect(await thumbnail(other, item)).not.toBe(first);
  client.credentials = { accessToken: 'second' };
  expect(readyPicture(client, 'trip', 'same')).toBeUndefined();
  const second = await thumbnail(client, item);
  expect(second?.url).not.toBe(first?.url);
  expect(revoke).toHaveBeenCalledWith(first?.url);
  expect(calls).toBe(3);
  releasePictures(client);
  releasePictures(other);
  expect(revoke).toHaveBeenCalledWith(second?.url);
  expect(readyPicture(client, 'trip', 'same')).toBeUndefined();
});

it('drops late decodes even after a new request for the same photo', async () => {
  const blocked = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const old = bitmap();
  vi.stubGlobal(
    'createImageBitmap',
    vi
      .fn(async () => bitmap())
      .mockImplementationOnce(async () => {
        blocked.resolve();
        await resume.promise;
        return old;
      }),
  );
  const client = new TupaClient(
    'https://example.test',
    { accessToken: 'first' },
    async () => new Response('tiny'),
  );
  const pending = thumbnail(client, item);
  await blocked.promise;
  releasePictures(client);
  const next = await thumbnail(client, item);
  resume.resolve();
  expect(await pending).toBeUndefined();
  expect(old.close).toHaveBeenCalledOnce();
  expect(readyPicture(client, 'trip', 'same')).toBe(next);
  releasePictures(client);
});
