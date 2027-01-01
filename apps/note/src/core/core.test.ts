import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverStore } from '@tupa/app-web/records/testing';
import { addDays, today } from '@tupa/app-web/time';
import { removeNote, saveNote, setStar } from './actions';
import { app } from './app';
import {
  findNotes,
  firstWords,
  groupNotes,
  mentions,
  nearTrip,
  noteType,
  plain,
  readNotes,
} from './model';
import { addressOf } from './refs';
import { addSamples, addSampleTrips, hasSamples, removeSamples } from './samples';
import { findThings, readThing, readTrips } from './things';

let store: RecordStore;
const notes = () => readNotes(store.getSnapshot().records);
const trips = () => readTrips(store.getSnapshot().records);
beforeEach(() => {
  store = memoryStore();
});

describe('a note', () => {
  it('is named by its first words until it has a title', async () => {
    const note = await saveNote(store, undefined, {
      title: '',
      content: '# Milk\n\nand **bread**',
    });
    expect(notes()[0]).toMatchObject({ title: 'Milk', named: false });
    await saveNote(store, note, { title: '', content: 'Butter' });
    expect(notes()[0]).toMatchObject({ title: 'Butter', named: false });
    await saveNote(store, note, { title: ' Shopping ', content: 'Butter' });
    expect(notes()[0]).toMatchObject({ title: 'Shopping', named: true });
    expect(store.getSnapshot().records[0]!.payload).not.toHaveProperty('untitled');
  });

  it('cuts a long first line between words, and Chinese anywhere', () => {
    expect(firstWords('one two three four five six seven', 22)).toBe('one two three four');
    expect(firstWords('一二三四五六七八九十一二三四五六七八九十一二三四五', 22)).toHaveLength(22);
    expect(firstWords('- [ ] [Kyoto](tupa:tupa.trip/a/b) soon')).toBe('Kyoto soon');
    expect(firstWords('---\n\n**A** *b* `c` 3 * 4')).toBe('A b c 3 * 4');
  });

  it('keeps everything else that another app wrote into it', async () => {
    const zone = store.getSnapshot().home!;
    const [id] = await store.write(zone, [
      {
        kind: 'create',
        type: noteType,
        payload: { title: 'A', content: 'b', tags: ['x'], mood: 3 },
      },
    ]);
    await saveNote(store, { zoneId: zone, id: id! }, { title: 'A', content: 'c' });
    expect(store.getSnapshot().records[0]!.payload).toMatchObject({ tags: ['x'], mood: 3 });
  });

  it('comes back after it was deleted', async () => {
    const note = await saveNote(store, undefined, { title: 'A', content: '' });
    const undo = await removeNote(store, note);
    expect(notes()).toEqual([]);
    await undo();
    expect(notes()).toHaveLength(1);
  });

  it('does not look changed after it got a star', async () => {
    const before = new Date(Date.now() - 9 * 86_400_000);
    const note = await saveNote(store, undefined, { title: 'A', content: '' }, before);
    await setStar(store, note, true);
    expect(notes()[0]).toMatchObject({ star: true, changed: before.getTime() });
    await setStar(store, note, false);
    expect(notes()[0]!.star).toBe(false);
  });
});

describe('the wall', () => {
  const now = today();
  it('finds words wherever they are, and counts only open boxes', async () => {
    const zone = store.getSnapshot().home!;
    const trip = addressOf({
      type: 'tupa.trip',
      zoneId: zone,
      id: '01890000-0000-7000-8000-000000000002',
    });
    await saveNote(store, undefined, {
      title: 'Packing',
      content: `[Kyoto](${trip})\n\n- [ ] Socks\n- [x] Pass\n\n\`\`\`\n- [ ] no box\n\`\`\``,
    });
    await saveNote(store, undefined, { title: 'Soup', content: 'Lentils' });
    const titles = (some: { title: string }[]) => some.map(({ title }) => title);
    expect(titles(findNotes(notes(), 'kyoto socks'))).toEqual(['Packing']);
    expect(findNotes(notes(), 'tupa.trip')).toEqual([]);
    expect(titles(findNotes(notes(), 'LENTIL'))).toEqual(['Soup']);
    expect(notes().find(({ title }) => title === 'Packing')).toMatchObject({ open: 1, done: 1 });
  });

  it('puts what was changed last first, and stars before all', async () => {
    const at = (days: number) => new Date(Date.now() - days * 86_400_000);
    for (const days of [800, 20, 2])
      await saveNote(store, undefined, { title: `${days}`, content: '' }, at(days));
    const star = await saveNote(store, undefined, { title: 'star', content: '' }, at(500));
    await setStar(store, star, true);
    const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
    expect(groupNotes(notes(), now, dayOf).map(({ key }) => key)).toEqual([
      ...['first'],
      at(800).toISOString().slice(0, 4),
    ]);
  });

  it('brings the notes about a trip to the front when it is near', async () => {
    await addSampleTrips(store, 'en');
    await addSamples(store, 'en');
    const near = nearTrip(notes(), trips(), () => now)!;
    expect(near.trip.title).toBe('Seven days in Kyoto');
    expect(near.notes.map(({ title }) => title)).toEqual([
      'Before we fly home',
      'Words that open doors',
    ]);
    expect(nearTrip(notes(), trips(), () => addDays(now, 400))).toBeUndefined();
    expect(nearTrip([], trips(), () => now)).toBeUndefined();
  });

  it('knows where a record is mentioned', async () => {
    await addSampleTrips(store, 'en');
    await addSamples(store, 'en');
    expect(mentions(notes(), trips()[0]!.id)).toHaveLength(2);
  });
});

describe('things to put in', () => {
  const thing = (type: string, payload: object) =>
    readThing({
      ...{ id: crypto.randomUUID(), zoneId: '', type, payload, createdAt: '' },
      ...{ updatedAt: '', updatedBy: '', schemaVersion: 1, clocks: {}, deleted: false },
    } as never);

  it('says what tells them apart', () => {
    expect(thing('tupa.book', { title: 'Kitchen', author: 'Banana' })).toMatchObject({
      ...{ kind: 'book', title: 'Kitchen', facts: [{ words: 'Banana' }] },
    });
    expect(
      thing('tupa.photo', { title: 'IMG_1.HEIC', takenAt: '2026-05-01T10:00:00+02:00' }),
    ).toMatchObject({ title: '', facts: [{ day: '2026-05-01' }] });
    expect(
      thing('app.herbs.plant', { name: 'Basil', spot: 'Kitchen window', everyDays: 2 }),
    ).toMatchObject({ kind: 'other', title: 'Basil', facts: [{ words: 'Kitchen window' }] });
    expect(
      thing('tupa.bookmark', { title: 'Tides', url: 'https://www.example.com/a' }).facts,
    ).toEqual([{ words: 'example.com' }]);
  });

  it('is found by its name and its facts', () => {
    const all = [
      thing('tupa.book', { title: 'Kitchen', author: 'Banana Yoshimoto' }),
      thing('tupa.place', { name: 'Café' }),
    ];
    expect(findThings(all, 'yoshi')).toHaveLength(1);
    expect(findThings(all, '')).toHaveLength(2);
  });
});

describe('the examples', () => {
  it.each(['en', 'zh-Hans'])('stand alone in %s and can be taken out', async (locale) => {
    const own = await saveNote(store, undefined, { title: 'Mine', content: '' });
    await addSampleTrips(store, locale);
    await addSamples(store, locale);
    expect(notes().length).toBeGreaterThan(8);
    for (const { content } of notes()) expect(content).not.toMatch(/\{\{|\[\]/);
    expect(
      plain(
        notes()
          .map(({ content }) => content)
          .join('\n'),
      ),
    ).not.toContain('tupa:');
    expect(hasSamples(store)).toBe(true);
    await removeSamples(store);
    expect(hasSamples(store)).toBe(false);
    expect(notes().map(({ id }) => id)).toEqual([own.id]);
  });
});

describe('a real server', () => {
  it('takes every kind of write', async () => {
    store = await serverStore({ directory: app.directory, personal: app.personal });
    await store.sync();
    const note = await saveNote(store, undefined, { title: '', content: 'Hello' });
    await store.sync();
    await saveNote(store, note, { title: 'Hello', content: '- [ ] A' });
    await setStar(store, note, true);
    await addSamples(store, 'en');
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({ pending: 0, sync: 'synced' });
    expect(notes().find(({ id }) => id === note.id)).toMatchObject({
      ...{ title: 'Hello', named: true, star: true, open: 1 },
    });
    const undo = await removeNote(store, note);
    await undo();
    await store.sync();
    expect(store.getSnapshot().pending).toBe(0);
    await store.close();
  });
});
