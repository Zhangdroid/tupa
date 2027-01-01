import { memoryStore } from '@tupa/app-web/records';
import { expect, it } from 'vite-plus/test';
import { bringNotes, picturesIn, readBrought } from './bring';
import { readNotes } from './model';

it('finds the title where the other app put it', () => {
  expect(readBrought('Untitled.md', '# Pancakes\n\nMilk')).toMatchObject({
    ...{ title: 'Pancakes', content: 'Milk' },
  });
  expect(readBrought('Boiler.txt', '\uFEFFTurn right\r\nthen wait')).toMatchObject({
    ...{ title: 'Boiler', content: 'Turn right\nthen wait' },
  });
  expect(readBrought('Trip 0123456789abcdef0123456789abcdef.md', 'x').title).toBe('Trip');
  expect(
    readBrought('a.md', '---\ntitle: "Garden"\ntags: [home, "green"]\n---\n# Garden\n\nFig'),
  ).toEqual({ title: 'Garden', content: 'Fig', tags: ['home', 'green'] });
  expect(readBrought('a.md', '---\ntags:\n  - one\n  - two\ndate: 2025\n---\nx').tags).toEqual([
    ...['one', 'two'],
  ]);
  // Two lines across are no head.
  expect(readBrought('a.md', '---\nHello\n---\nx').content).toBe('---\nHello\n---\nx');
});

it('finds the pictures', () => {
  expect(picturesIn('![A](img/my%20cat.png "Cat") and ![[dog.jpg|300]]')).toEqual([
    ...['my cat.png', 'dog.jpg'],
  ]);
});

it('makes notes once, with their photos and days', async () => {
  const store = memoryStore();
  const lastModified = Date.parse('2024-05-06T10:00:00Z');
  const files = [
    new File(['# Cat\n\nHere ![](cat.png) she is\n\n![](gone.png)'], 'cat.md', { lastModified }),
    new File(['x'], 'cat.png', { type: 'image/png' }),
    new File(['Milk'], 'List.txt', { lastModified }),
  ];
  const zoneId = store.getSnapshot().home!;
  const id = '01890000-0000-7000-8000-000000000002';
  let added = 0;
  const bring = () =>
    bringNotes(store, files, async () => (added++, { type: 'tupa.photo', zoneId, id }));
  expect(await bring()).toMatchObject({ ids: { length: 2 }, known: 0, failed: 0 });
  const cat = readNotes(store.getSnapshot().records).find(({ title }) => title === 'Cat')!;
  expect(cat.content).toBe(
    `Here\n\n[…](tupa:tupa.photo/${zoneId}/${id})\n\nshe is\n\n![](gone.png)`,
  );
  expect(cat.refs).toHaveLength(1);
  expect(new Date(cat.changed).toISOString()).toBe('2024-05-06T10:00:00.000Z');
  expect(added).toBe(1);
  expect(await bring()).toMatchObject({ ids: [], known: 2, failed: 0 });
});

it('takes thousands in a few steps, and leaves out only the one that is refused', async () => {
  const store = memoryStore();
  let steps = 0;
  store.subscribe(() => steps++);
  const files = Array.from(
    { length: 1000 },
    (_, n) => new File([`# ${n}\n\nWords`], `${n}.md`, { lastModified: 1 }),
  );
  const never = async () => Promise.reject(Error());
  expect(await bringNotes(store, files, never)).toMatchObject({ ids: { length: 1000 }, failed: 0 });
  expect(steps).toBeLessThan(40);

  const other = memoryStore();
  const write = other.write.bind(other);
  other.write = async (zoneId, writes) => {
    const at = writes.findIndex((one) => one.kind === 'create' && one.payload.title === '150');
    if (at < 0) return write(zoneId, writes);
    await write(zoneId, writes.slice(0, at));
    throw Error('too_large');
  };
  const { ids, failed } = await bringNotes(other, files.slice(0, 300), never);
  expect(failed).toBe(1);
  expect(new Set(ids).size).toBe(299);
  expect(readNotes(other.getSnapshot().records)).toHaveLength(299);
});
