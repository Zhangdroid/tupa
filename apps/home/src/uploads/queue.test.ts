import type { CloudRecord, Mutation } from '@tupa/schemas';
import { describe, expect, it, vi } from 'vite-plus/test';
import { createUploads, type UploadServer } from './queue';
import type { UploadStore, Waiting } from './store';

class Refusal extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code);
  }
}

/** A server that keeps one record for each source, as the real one does. */
function fakeServer(more: Partial<UploadServer> = {}) {
  const records = new Map<string, { id: string; deleted: boolean }>();
  const files = new Map<string, Blob>();
  const server: UploadServer = {
    limit: async () => 1000,
    find: async (source) => {
      const found = records.get(source);
      return found && ({ ...found, payload: {} } as CloudRecord);
    },
    send: async (file, hash) => void files.set(hash, file),
    async push({ id, source, deleted }: Mutation) {
      if (!source) {
        for (const record of records.values()) if (record.id === id) record.deleted = !!deleted;
        return;
      }
      const before = records.get(source);
      if (before && before.id !== id) throw new Refusal(409, 'duplicate_source');
      records.set(source, { id, deleted: false });
    },
    ...more,
  };
  return { server, records, files };
}
function memory(kept = new Map<string, Waiting>()) {
  const store: UploadStore = {
    all: async () => [...kept.values()],
    has: async (id) => kept.has(id),
    put: async (item) => void kept.set(item.id, item),
    remove: async (id) => void kept.delete(id),
  };
  return { store, kept };
}
const open = (server: UploadServer, store: UploadStore) =>
  createUploads({
    server,
    store,
    hash: (file) => file.text(),
    describe: async (_, title, assetId) => ({ type: 'tupa.file', payload: { title, assetId } }),
  });
const file = (content: string, name = `${content}.pdf`) => ({ name, file: new Blob([content]) });
const done = (uploads: ReturnType<typeof open>) =>
  vi.waitFor(() => expect(uploads.getSnapshot().waiting).toBe(0));

describe('uploads', () => {
  it('ends a round only once all of it is counted', async () => {
    const { store } = memory();
    const uploads = open(fakeServer().server, store);
    const ends: number[] = [];
    uploads.subscribe(() => {
      const { waiting, added } = uploads.getSnapshot();
      if (!waiting && added) ends.push(added);
    });
    await uploads.add([file('a'), file('b'), file('c')]);
    await done(uploads);
    expect([...new Set(ends)]).toEqual([3]);
  });

  it('adds many files once each and forgets its copies', async () => {
    const { server, records, files } = fakeServer();
    const { store, kept } = memory();
    const uploads = open(server, store);
    await uploads.add([...Array(20).keys()].map((n) => file(`file ${n}`)));
    await done(uploads);
    expect(uploads.getSnapshot()).toMatchObject({ added: 20, known: 0, bytes: 0, failures: [] });
    expect(records.size).toBe(20);
    expect(files.size).toBe(20);
    expect(kept.size).toBe(0);
    expect(uploads.atRisk()).toBe(false);
  });

  it('knows a file that is there, also when it comes twice in one round', async () => {
    const { server, records } = fakeServer();
    const uploads = open(server, memory().store);
    await uploads.add([file('same'), file('same', 'copy.pdf'), file('other')]);
    await done(uploads);
    expect(uploads.getSnapshot()).toMatchObject({ added: 2, known: 1, failures: [] });
    await uploads.add([file('same')]);
    await done(uploads);
    expect(uploads.getSnapshot()).toMatchObject({ added: 0, known: 1 });
    expect(records.size).toBe(2);
  });

  it('brings back a file that was deleted', async () => {
    const { server, records } = fakeServer();
    records.set('upload:back', { id: 'old', deleted: true });
    const uploads = open(server, memory().store);
    await uploads.add([file('back')]);
    await done(uploads);
    expect(records.get('upload:back')).toEqual({ id: 'old', deleted: false });
    expect(uploads.getSnapshot().added).toBe(1);
  });

  it('takes back exactly what a round has added', async () => {
    const { server, records } = fakeServer();
    const uploads = open(server, memory().store);
    await uploads.add([file('old')]);
    await done(uploads);
    await uploads.add([file('old'), file('new'), file('newer')]);
    await done(uploads);
    await uploads.undo(uploads.getSnapshot().fresh);
    expect([...records].map(([source, { deleted }]) => [source, deleted])).toEqual([
      ['upload:old', false],
      ['upload:new', true],
      ['upload:newer', true],
    ]);
  });

  it('keeps the name of the folder that a file lay in', async () => {
    const fake = fakeServer();
    const push = vi.fn(fake.server.push);
    const uploads = open({ ...fake.server, push }, memory().store);
    await uploads.add([{ ...file('scan 1'), folder: 'House papers' }, file('alone')]);
    await done(uploads);
    const patches = push.mock.calls.map(([{ patch }]) => patch);
    expect(patches.find((patch) => patch?.assetId === 'scan 1')).toMatchObject({
      folder: 'House papers',
    });
    expect(patches.find((patch) => patch?.assetId === 'alone')).not.toHaveProperty('folder');
  });

  it('waits for a connection and goes on with the same IDs after a restart', async () => {
    let online = false;
    const fake = fakeServer();
    const push = vi.fn(async (change: Mutation) => {
      await fake.server.push(change);
      // The server has it, and only the answer is lost.
      if (!online) throw TypeError('Failed to fetch');
    });
    const { store, kept } = memory();
    const first = open({ ...fake.server, push }, store);
    await first.add([file('a'), file('b')]);
    await vi.waitFor(() => expect(first.getSnapshot().stopped).toBe('offline'));
    expect(kept.size).toBe(2);
    first.close();

    online = true;
    const second = open({ ...fake.server, push }, store);
    await second.start();
    await done(second);
    expect(kept.size).toBe(0);
    expect(fake.records.size).toBe(2);
    expect(new Set(push.mock.calls.map(([{ op }]) => op)).size).toBe(2);
  });

  it('stops when the server is full and keeps every file', async () => {
    let room = 1;
    const fake = fakeServer({
      send: async () => {
        if (room-- <= 0) throw new Refusal(413, 'quota_exceeded');
      },
    });
    const { store, kept } = memory();
    const uploads = open(fake.server, store);
    await uploads.add([file('a'), file('b'), file('c')]);
    await vi.waitFor(() => expect(uploads.getSnapshot().stopped).toBe('full'));
    await vi.waitFor(() => expect(uploads.getSnapshot()).toMatchObject({ added: 1, waiting: 2 }));
    expect(kept.size).toBe(2);
    room = 9;
    uploads.resume();
    await done(uploads);
    expect(uploads.getSnapshot()).toMatchObject({ added: 3, stopped: undefined });
  });

  it('names what cannot be added and goes on with the rest', async () => {
    let refuses = true;
    const fake = fakeServer({
      async send(_, hash) {
        if (refuses && hash === 'odd') throw new Refusal(422, 'hash_mismatch');
      },
    });
    const { store, kept } = memory();
    const uploads = open(fake.server, store);
    await uploads.add([file('x'.repeat(1001), 'film.mov'), file('odd'), file(''), file('fine')]);
    await done(uploads);
    const { added, types, failures } = uploads.getSnapshot();
    expect([added, types]).toEqual([1, ['tupa.file']]);
    expect(failures.map(({ name, reason }) => `${name} ${reason}`).sort()).toEqual([
      '.pdf empty',
      'film.mov large',
      'odd.pdf refused',
    ]);
    // A refused file is there after a restart too, until the person decides.
    expect([...kept.values()].map(({ name }) => name)).toEqual(['odd.pdf']);
    const later = open(fake.server, store);
    await later.start();
    expect(later.getSnapshot().failures).toMatchObject([{ name: 'odd.pdf', reason: 'refused' }]);
    refuses = false;
    later.retry();
    await done(later);
    expect(later.getSnapshot()).toMatchObject({ added: 1, failures: [] });
    await vi.waitFor(() => expect(kept.size).toBe(0));
  });

  it('goes on without room on the device, and says that the page has to stay', async () => {
    const { store } = memory();
    let release = () => {};
    const gate = new Promise<void>((open) => (release = open));
    const fake = fakeServer({ send: () => gate });
    const uploads = open(fake.server, {
      ...store,
      put: async () => Promise.reject(Error('QuotaExceededError')),
    });
    await uploads.add([file('a'), file('b')]);
    expect(uploads.getSnapshot()).toMatchObject({ fragile: true, waiting: 2 });
    expect(uploads.atRisk()).toBe(true);
    release();
    await done(uploads);
    expect(uploads.getSnapshot()).toMatchObject({ added: 2, fragile: false });
  });
});
