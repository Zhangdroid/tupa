import { memoryStore } from '@tupa/app-web/records';
import { serverDevices } from '@tupa/app-web/records/testing';
import { expect, it } from 'vite-plus/test';
import { saveNote } from './actions';
import { app } from './app';
import { readNotes, type Note } from './model';
import { currentNotes, itemsOf, tick } from './open';
import { rescue } from './rescue';
import type { Trip } from './things';

const content = '- [ ] Pack\n```\n- [ ] code\n```\n> - [x] Send **cards**\n* [ ] Ask';

it('finds the lines with a box, but none in code', () => {
  expect(itemsOf({ content } as Note).map(({ words, done }) => [words, done])).toEqual([
    ['Pack', false],
    ['Send cards', true],
    ['Ask', false],
  ]);
});

it('ticks one box and leaves every other sign as it is', () => {
  expect(tick(content, 2, true)).toBe(content.replace('[ ] Ask', '[x] Ask'));
  expect(tick(tick(content, 0, true), 0, false)).toBe(content);
  expect(tick(content, 9, true)).toBe(content);
});

it('lets the open boxes of an old trip rest', () => {
  const now = Date.parse('2026-12-24');
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const about = (n: number) => `[Trip](tupa:tupa.trip/${id(0)}/${id(n)})`;
  const note = (id: string, content: string, days: number, star = false) =>
    ({ id, content, star, changed: now - days * 86_400_000 }) as Note;
  const trips = [
    { id: id(1), to: '2026-11-01' },
    { id: id(2), to: '2027-01-02' },
  ] as Trip[];
  const notes = [
    note('over', about(1), 1),
    note('ahead', about(2), 90),
    note('fresh', 'a', 2),
    note('old', 'a', 90),
    note('kept', 'a', 90, true),
  ];
  expect(currentNotes(notes, trips, now, '2026-12-24').map(({ id }) => id)).toEqual([
    ...['ahead', 'fresh', 'kept'],
  ]);
});

it('keeps the words of a device whose change came too late', async () => {
  const { types, personal } = app;
  const { device, client } = await serverDevices({
    ...{ directory: 'tupa.note', app: 'note', types, personal },
  });
  const [phone, mac] = [device(), device()];
  const notes = (store: typeof phone) =>
    readNotes(store.getSnapshot().records).map(({ content }) => content);
  await Promise.all([phone.sync(), mac.sync()]);
  const note = await saveNote(phone, undefined, { title: 'House', content: 'first' });
  await phone.sync();
  await mac.sync();

  const onPhone = { title: 'House', content: 'first\n\nten lines from the train' };
  await saveNote(phone, note, onPhone);
  await new Promise((done) => setTimeout(done, 5));
  await saveNote(mac, note, { title: 'House', content: 'first, corrected' });
  await mac.sync();
  await phone.sync();
  // The server keeps the later text and has never seen the other one.
  expect(notes(phone)).toEqual(['first, corrected']);
  const wasSaid = async (zoneId: string, id: string, content: string) =>
    (await client.zoneHistory(zoneId, id)).items.some(
      ({ record }) => record.payload.content === content,
    );
  expect(await rescue(phone, { [note.id]: onPhone }, wasSaid)).toEqual(['House']);
  expect(notes(phone).sort()).toEqual([onPhone.content, 'first, corrected']);

  // Words that arrived and were changed afterwards are among the earlier versions.
  expect(await rescue(phone, { [note.id]: { title: 'House', content: 'first' } }, wasSaid)).toEqual(
    [],
  );
  await Promise.all([phone.close(), mac.close()]);
});

it('does nothing when the words are there', async () => {
  const store = memoryStore();
  expect(await rescue(store, {}, async () => false)).toEqual([]);
});
