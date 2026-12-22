/// <reference types="node" />
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverStore } from '@tupa/app-web/records/testing';
import { describe, expect, it } from 'vite-plus/test';
import { removeItem, saveItem } from './actions';
import { byDay, directory, readItems, types } from './model';
import { addSamples, hasSamples, removeSamples } from './samples';

const items = (store: RecordStore) => readItems(store.getSnapshot().records);

// The server is stricter than memory. An edit it refuses would keep everything from syncing.
describe.each([
  ['memory', async () => memoryStore()],
  ['server', () => serverStore({ directory, app: 'sample', types })],
])('%s', (name, open) => {
  const settled = async (store: RecordStore) => {
    await store.sync();
    if (name === 'server')
      expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  };

  it('adds, edits, deletes and brings back', async () => {
    const store = await open();
    await saveItem(store, { title: ' Walk ', day: '2026-12-21', notes: '' });
    await saveItem(store, { title: 'Read', day: '2026-12-22', notes: 'Two chapters' });
    await settled(store);
    expect(byDay(items(store)).map(({ day }) => day)).toEqual(['2026-12-22', '2026-12-21']);

    const walk = items(store)[1]!;
    expect(walk.title).toBe('Walk');
    await saveItem(store, { ...walk, title: 'Long walk' }, walk);
    const undo = await removeItem(store, items(store)[1]!);
    expect(items(store).map(({ title }) => title)).toEqual(['Read']);
    await undo();
    await settled(store);
    expect(items(store).map(({ title }) => title)).toEqual(['Read', 'Long walk']);
    await store.close();
  });

  it('takes out only the samples', async () => {
    const store = await open();
    await saveItem(store, { title: 'Mine', day: '2026-12-21', notes: '' });
    await addSamples(store, 'zh-Hans');
    expect(hasSamples(store)).toBe(true);
    await removeSamples(store);
    await settled(store);
    expect(items(store).map(({ title }) => title)).toEqual(['Mine']);
    await store.close();
  });
});
