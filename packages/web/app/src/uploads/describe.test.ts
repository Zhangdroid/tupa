import type { CloudRecord } from '@tupa/schemas';
import type { TupaClient } from '@tupa/sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import files from '../../../../../apps/home/shared/Tests/files.json';
import { describeFile } from './describe';
import { isFile, refile } from './refile';

const bytesOf = (head: string) => Uint8Array.from(head, (letter) => letter.charCodeAt(0));

describe('sorting files', () => {
  // The iPhone app runs the same list.
  it.each(files)('puts %s in its place', async (name, head, type, mime) => {
    const { type: found, payload } = await describeFile(new Blob([bytesOf(head!)]), name!, 'hash');
    expect([found, payload.mime ?? null, payload.title]).toEqual([type, mime, name]);
  });
  it('listens to the browser only where nothing else says it', async () => {
    const typeOf = async (name: string, type: string) =>
      (await describeFile(new Blob(['hello'], { type }), name, 'hash')).type;
    expect(await typeOf('a.unknown', 'audio/x-rare')).toBe('tupa.audio');
    expect(await typeOf('a.psd', 'image/vnd.adobe.photoshop')).toBe('app.home.other');
    expect(await typeOf('program.ts', 'video/mp2t')).toBe('app.home.other');
  });
});

describe('another kind', () => {
  const record = {
    id: 'old',
    zoneId: 'home',
    type: 'app.home.other',
    source: 'upload:1',
    createdAt: '2026-01-01T00:00:00Z',
    payload: { title: 'Ticket', assetId: '1' },
  } as unknown as CloudRecord;
  const client = (found: Partial<CloudRecord>[] = []) => ({
    timeline: vi.fn(async (_: Record<string, string>) => ({ items: found, next: null })),
    push: vi.fn(async (_: object[]) => ({ items: [] })),
    setDeleted: vi.fn(async (): Promise<CloudRecord[]> => []),
    erase: vi.fn(async () => {}),
    get: vi.fn(async (id: string) => ({ ...record, id })),
  });
  const run = (fake: ReturnType<typeof client>) =>
    refile(fake as unknown as TupaClient, record, 'tupa.file');

  it('moves all that a file says to a record of the other kind', async () => {
    expect(isFile(record)).toBe(true);
    expect(isFile({ ...record, payload: {} })).toBe(false);
    const fake = client();
    const moved = await run(fake);
    const [change] = fake.push.mock.calls[0]![0];
    const { source, payload: patch } = record;
    expect(change).toMatchObject({ type: 'tupa.file', source, patch });
    // The day it was added stays, also after the kind changes once more.
    expect(change).toMatchObject({ patch: { addedAt: record.createdAt } });
    expect(fake.get).toHaveBeenCalledWith(moved.id);
    expect(fake.setDeleted).toHaveBeenCalledWith('home', [record], true);
    expect(fake.erase).toHaveBeenCalledWith({ zoneId: 'home', id: 'old' });
  });
  it('goes on where it stopped, and keeps the old one until then', async () => {
    const stopped = client();
    stopped.setDeleted.mockResolvedValue([record]);
    await expect(run(stopped)).rejects.toThrow('not_refiled');
    expect(stopped.erase).not.toHaveBeenCalled();
    const again = client([{ id: 'new' }]);
    await run(again);
    expect(again.push.mock.calls[0]![0]).toEqual([
      expect.objectContaining({
        id: 'new',
        deleted: false,
        patch: expect.objectContaining(record.payload),
      }),
    ]);
  });
});
