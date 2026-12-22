import { expect, it } from 'vite-plus/test';
import { demoStore } from './demo';
import type { RecordStore } from './types';

function browser() {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
  const open = (made: string) =>
    demoStore({
      name: 'tupa.demo.trip',
      made,
      storage,
      addSamples: async (store) => {
        await store.createZone('Trip', { type: 'tupa.trip', payload: { title: `Kyoto ${made}` } });
      },
    });
  return { items, open, storage };
}
const titles = (store: RecordStore) => store.getSnapshot().records.map((r) => r.payload.title);

it('makes new examples each day until the visitor changes something', async () => {
  const { open } = browser();
  const first = await open('monday');
  // A reload keeps the ids, so the address of a trip still works.
  const again = await open('monday');
  expect(again.getSnapshot().records).toEqual(first.getSnapshot().records);
  const next = await open('tuesday');
  expect(titles(next)).toEqual(['Kyoto tuesday']);

  await next.createZone('Trip', { type: 'tupa.trip', payload: { title: 'Oslo' } });
  const [example] = next.getSnapshot().records;
  await next.write(example!.zoneId, [{ kind: 'remove', id: example!.id }]);
  expect(titles(await open('friday'))).toEqual(['Oslo']);
});

it('starts again when what it kept cannot be read', async () => {
  const { items, open } = browser();
  for (const broken of [
    '{',
    JSON.stringify({ changed: true, records: [{ type: 'tupa.trip', payload: { title: 7 } }] }),
  ]) {
    items.set('tupa.demo.trip', broken);
    expect(titles(await open('monday'))).toEqual(['Kyoto monday']);
  }
});

it('still works when the browser refuses storage', async () => {
  const refuse = () => {
    throw new DOMException('refused', 'QuotaExceededError');
  };
  const store = await demoStore({
    name: 'tupa.demo.trip',
    made: 'monday',
    storage: { getItem: refuse, setItem: refuse },
    addSamples: async () => {},
  });
  await store.createZone('Trip', { type: 'tupa.trip', payload: { title: 'Oslo' } });
  expect(titles(store)).toEqual(['Oslo']);
});
