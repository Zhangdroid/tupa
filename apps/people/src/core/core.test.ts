import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverStore } from '@tupa/app-web/records/testing';
import { addDays, today } from '@tupa/app-web/time';
import {
  addLine,
  addPeople,
  addPerson,
  changePerson,
  giftTask,
  giveGift,
  leaveTrip,
  linkPhotos,
  moveTasks,
  nameToo,
  remindOf,
  removePerson,
} from './actions';
import { app } from './app';
import {
  dayIn,
  firstDay,
  isDay,
  isSunUp,
  lunarOf,
  nextTime,
  parseDay,
  roundDays,
  writeDay,
} from './calendar';
import { firstChoice, readBirthday, readContacts } from './contacts';
import { calendarOf } from './ics';
import {
  comingDays,
  findPeople,
  leading,
  linesOf,
  newFaces,
  photoType,
  readLibrary,
  travelerType,
  tripsWith,
  tripType,
  visitTo,
  whoIs,
} from './model';
import { addSamples, addSampleTrip, hasSamples, removeSamples } from './samples';

const now = '2026-12-24';
let store: RecordStore;
const library = (from = store) => readLibrary(from.getSnapshot().records);
const who = (name: string) => library().people.find((one) => one.name === name)!;
const trip = (title: string, people: string[], more = {}) =>
  store.createZone(
    title,
    {
      type: tripType,
      payload: { title, tripV1: { startDay: '2026-12-30', endDay: '2027-01-04', ...more } },
    },
    people.map((name) => ({ type: travelerType, payload: { name } })),
  );
beforeEach(() => {
  store = memoryStore([], undefined, app.personal);
});

describe('the days of a year', () => {
  it('finds the next one, today included, and how many years it has been', () => {
    expect(nextTime({ month: 12, day: 24, year: 1990 }, now)).toEqual({
      day: now,
      left: 0,
      years: 36,
    });
    expect(nextTime({ month: 12, day: 23, year: 1990 }, now)).toMatchObject({
      day: '2027-12-23',
      years: 37,
    });
    expect(nextTime({ month: 1, day: 2 }, now)).toEqual({ day: '2027-01-02', left: 9 });
  });
  it('keeps February 29 on the 28th in other years', () => {
    expect(nextTime({ month: 2, day: 29, year: 2000 }, now).day).toBe('2027-02-28');
    expect(dayIn({ month: 2, day: 29 }, 2028)).toBe('2028-02-29');
  });
  it('counts lunar days, over a new year, a month that comes twice and a short one', () => {
    expect(dayIn({ month: 8, day: 15, lunar: true }, 2026)).toBe('2026-09-25');
    expect(dayIn({ month: 1, day: 1, lunar: true }, 2027)).toBe('2027-02-06');
    // The last month of 2026 lies in 2027.
    expect(nextTime({ month: 12, day: 8, year: 1950, lunar: true }, '2027-01-02')).toMatchObject({
      day: '2027-01-15',
      years: 76,
    });
    expect(lunarOf('2025-08-01').leap).toBe(true);
    expect(dayIn({ month: 6, day: 8, lunar: true }, 2025)).toBe('2025-07-02');
    for (let year = 1930; year < 2060; year++)
      for (const month of [1, 6, 12]) {
        const day = dayIn({ month, day: 30, lunar: true }, year);
        expect([29, 30]).toContain(lunarOf(day).day);
        expect(lunarOf(day)).toMatchObject({ year, month });
      }
  });
  it('writes a day as address books do, and reads it again', () => {
    for (const one of [
      { month: 6, day: 18, year: 1993 },
      { month: 6, day: 18 },
    ])
      expect(parseDay(writeDay(one))).toEqual(one);
    expect(parseDay('1950-02-30')).toBeUndefined();
    expect(parseDay('1950-02-30', true)).toEqual({ month: 2, day: 30, year: 1950, lunar: true });
    expect(isDay({ month: 2, day: 29, year: 2001 })).toBe(false);
    expect(firstDay({ month: 8, day: 15, year: 1946, lunar: true })).toBe('1946-09-10');
  });
  it('knows the round numbers', () => {
    expect(roundDays('1999-08-18', '2026-12-24')).toEqual({ count: 10_000, day: '2027-01-03' });
    expect(roundDays('1999-01-01', '2026-12-24')).toBeUndefined();
  });
});

describe('who comes next', () => {
  it('leads with everyone of the next day, and never with someone who has died', async () => {
    const [gran, mia, theo] = [
      await addPerson(store, {
        name: 'Gran',
        birthday: { month: 12, day: 25, year: 1930 },
        remembered: true,
      }),
      await addPerson(store, { name: 'Mia', birthday: { month: 12, day: 28, year: 1993 } }),
      await addPerson(store, { name: 'Theo', birthday: { month: 12, day: 28 } }),
    ];
    await addLine(store, {
      kind: 'day',
      text: 'Wedding',
      people: [mia, theo],
      day: { month: 3, day: 2, year: 2020 },
    });
    const days = comingDays(library(), now);
    expect(days.map(({ key, years }) => [key, years])).toEqual([
      [gran, undefined],
      [mia, 33],
      [theo, undefined],
      [expect.any(String), 7],
    ]);
    expect(days[3]!.people.map(({ name }) => name)).toEqual(['Mia', 'Theo']);
    expect(leading(days).map(({ key }) => key)).toEqual([mia, theo]);
  });
  it('finds people by a word about them', async () => {
    const id = await addPerson(store, { name: 'Zoë', relationship: 'Cousin' });
    await addLine(store, { kind: 'know', text: 'Learns pottery', people: [id] });
    for (const q of ['zoe', 'cous', 'pottery zoe'])
      expect(findPeople(library(), q)).toHaveLength(1);
    expect(findPeople(library(), 'golf')).toHaveLength(0);
  });
});

describe('changes', () => {
  it('takes out what was cleared and keeps what it does not know', async () => {
    const id = await addPerson(store, {
      ...{ name: 'Li', phone: '1', birthday: { month: 8, day: 15, year: 1946, lunar: true } },
    });
    expect(who('Li').record.payload).toMatchObject({
      birthday: '1946-09-10',
      lunarBirthday: '1946-08-15',
    });
    await store.write(store.getSnapshot().home!, [{ kind: 'update', id, patch: { website: 'x' } }]);
    await changePerson(store, who('Li'), { name: 'Li', birthday: { month: 2, day: 3 } });
    expect(who('Li').record.payload).toEqual({ name: 'Li', birthday: '--02-03', website: 'x' });
  });
  it('takes someone out with their own lines, and brings all back', async () => {
    const [a, b] = [await addPerson(store, { name: 'A' }), await addPerson(store, { name: 'B' })];
    await addLine(store, { kind: 'know', text: 'only a', people: [a] });
    await addLine(store, { kind: 'day', text: 'both', people: [a, b], day: { month: 1, day: 1 } });
    const undo = await removePerson(store, library(), who('A'));
    expect(library().lines.map(({ text }) => text)).toEqual(['both']);
    expect(comingDays(library(), now)[0]!.people.map(({ name }) => name)).toEqual(['B']);
    await undo();
    expect(library().people).toHaveLength(2);
    expect(library().lines).toHaveLength(2);
  });
  it('pins lines, ticks gifts off, and puts one line on the list', async () => {
    const id = await addPerson(store, { name: 'A', birthday: { month: 1, day: 20 } });
    await addLine(store, { kind: 'know', text: 'pinned', people: [id], first: true });
    await addLine(store, { kind: 'know', text: 'newer', people: [id] });
    await addLine(store, { kind: 'gift', text: 'scarf', people: [id] });
    expect(linesOf(library(), who('A'), 'know').map(({ text }) => text)).toEqual([
      'pinned',
      'newer',
    ]);
    await giveGift(store, linesOf(library(), who('A'), 'gift')[0]!, now);
    expect(linesOf(library(), who('A'), 'gift')[0]!.given).toBe(now);
    await remindOf(store, who('A'), { title: 'Gift', next: '2027-01-20', now });
    expect(giftTask(library(), who('A'), '2027-01-20')!.payload.due).toBe('2027-01-13');
    await changePerson(store, who('A'), { name: 'A', birthday: { month: 1, day: 10 } });
    await moveTasks(store, library(), id, now);
    expect(giftTask(library(), who('A'), '2027-01-10')!.payload.due).toBe('2027-01-03');
  });
});

describe('trips and photos', () => {
  it('finds trips by name, by first name and by another name, and leaves out a wrong one', async () => {
    await addPerson(store, { name: 'Mia Lindqvist' });
    await addPerson(store, { name: 'Mum' });
    await trip('Kyoto', ['Me', 'Mia', 'Helen']);
    expect(tripsWith(library(), who('Mia Lindqvist'))).toHaveLength(1);
    expect(newFaces(library()).map(({ name }) => name)).toEqual(['Helen']);
    await nameToo(store, who('Mum'), 'Helen');
    expect(newFaces(library())).toEqual([]);
    expect(tripsWith(library(), who('Mum'))).toHaveLength(1);
    const undo = await leaveTrip(store, who('Mum'), library().trips[0]!.id);
    expect(tripsWith(library(), who('Mum'))).toHaveLength(0);
    await undo();
    expect(tripsWith(library(), who('Mum'))).toHaveLength(1);
    await addPerson(store, { name: 'Mia Chen' });
    expect(whoIs('Mia', library().people)).toBeUndefined();
  });
  it('sees that a trip leads to someone', async () => {
    await addPerson(store, {
      name: 'T',
      livesIn: { name: 'Lisbon', latitude: 38.72, longitude: -9.13 },
    });
    await trip('Portugal', ['Me'], {
      destinations: [{ name: 'Lisboa', latitude: 38.7, longitude: -9.1 }],
    });
    expect(visitTo(library(), who('T'), now)?.title).toBe('Portugal');
    expect(visitTo(library(), who('T'), '2027-02-01')).toBeUndefined();
  });
  it('links photos and takes the links back', async () => {
    await addPerson(store, { name: 'A' });
    const home = store.getSnapshot().home!;
    const [one, two] = await store.write(
      home,
      ['a', 'b'].map((sign) => ({
        kind: 'create',
        type: photoType,
        payload: { assetId: sign.repeat(64) },
      })),
    );
    await linkPhotos(store, who('A'), library().photos, new Set([one!, two!]));
    await linkPhotos(store, who('A'), library().photos, new Set([two!]));
    expect(
      library()
        .photos.filter(({ people }) => people.length)
        .map(({ id }) => id),
    ).toEqual([two]);
  });
});

describe('contacts', () => {
  const card = (...lines: string[]) =>
    ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n');
  it('reads what phones write', () => {
    const [a, b, c, d] = readContacts(
      [
        card(
          'N:Lindqvist;Mia;;;',
          'FN:Mia Lindqvist',
          'BDAY;VALUE=date:1993-06-18',
          'item1.EMAIL;type=INTERNET:mia@example.com',
          'TEL;type=CELL:+49 30\r\n  1',
        ),
        card('N:林;知夏;;;', 'BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-29'),
        card('FN:Doe\\, Jo', 'BDAY:--0318', 'PHOTO;ENCODING=b;TYPE=JPEG:aGk=\r\n aGk='),
        card(
          'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E6=9E=97;=E5=A4=8F;;;',
          'X-ALTBDAY;CALSCALE=chinese:--08-15',
        ),
      ].join('\n'),
    );
    expect(a).toEqual({
      name: 'Mia Lindqvist',
      birthday: { month: 6, day: 18, year: 1993 },
      email: 'mia@example.com',
      phone: '+49 30 1',
    });
    expect(b).toEqual({ name: '林知夏', birthday: { month: 2, day: 29 } });
    expect(c).toMatchObject({
      name: 'Doe, Jo',
      birthday: { month: 3, day: 18 },
      photo: { type: 'image/jpeg', data: 'aGk=aGk=' },
    });
    expect(d).toEqual({ name: '林夏', birthday: { month: 8, day: 15, lunar: true } });
    expect(readBirthday('2024-13-40')).toBeUndefined();
    expect(readContacts('nothing here')).toEqual([]);
  });
  it('ticks the birthdays of a small file, and nobody in a large one', async () => {
    const some = (count: number) =>
      Array.from({ length: count }, (_, at) => ({
        name: `P${at}`,
        birthday: { month: 1, day: 1 },
      }));
    expect(
      firstChoice([...some(3), { name: 'Plumber' }], ({ name }) => name === 'P0'),
    ).toHaveLength(2);
    expect(firstChoice(some(21), () => false)).toHaveLength(0);
    const undo = await addPeople(store, some(60));
    expect(library().people).toHaveLength(60);
    await undo();
    expect(library().people).toHaveLength(0);
  });
});

it('writes a calendar that rings, with lunar days spelled out', async () => {
  await addPerson(store, { name: 'Jo, too', birthday: { month: 2, day: 29, year: 1992 } });
  await addPerson(store, { name: '外婆', birthday: { month: 8, day: 15, lunar: true } });
  const file = calendarOf(
    comingDays(library(), now),
    ({ people }) => people[0]!.name,
    new Date(`${now}T00:00:00Z`),
  );
  expect(file).toContain('SUMMARY:Jo\\, too\r\n');
  expect(file).toContain('BYMONTHDAY=-1');
  expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(21);
  expect(file).toContain('DTSTART;VALUE=DATE:20270915');
  expect(file.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(
    true,
  );
});

it('adds samples that the server takes, and takes only them out again', async () => {
  const { directory, types, personal } = app;
  const real = await serverStore({ directory, app: app.path, types, personal });
  await real.sync();
  await addPerson(real, { name: 'Mine' });
  await addSamples(real, 'zh-Hans');
  await real.sync();
  expect(real.getSnapshot()).toMatchObject({ pending: 0, sync: 'synced' });
  const all = library(real);
  expect(all.people).toHaveLength(9);
  expect(leading(comingDays(all, today()))[0]).toMatchObject({
    day: addDays(today(), 5),
    years: 80,
  });
  await removeSamples(real);
  await real.sync();
  expect(hasSamples(real)).toBe(false);
  expect(library(real).people.map(({ name }) => name)).toEqual(['Mine']);
  expect(real.getSnapshot().sync).toBe('synced');
  await real.close();
  await addSampleTrip(store, 'en');
  await addSamples(store, 'en');
  expect(tripsWith(library(), who('Mia Lindqvist'))).toHaveLength(2);
  expect(newFaces(library()).map(({ name }) => name)).toEqual(['Joana']);
});

it('the sun is up where it is day', () => {
  const berlin = { latitude: 52.5, longitude: 13.4 };
  const sun = (place: typeof berlin, at: string) => isSunUp(place, new Date(at));
  // Sunset is at 15:57 in December and at 21:33 in June.
  expect(sun(berlin, '2026-12-24T14:30Z')).toBe(true);
  expect(sun(berlin, '2026-12-24T15:20Z')).toBe(false);
  expect(sun(berlin, '2026-06-21T19:10Z')).toBe(true);
  expect(sun(berlin, '2026-06-21T20:00Z')).toBe(false);
  expect(sun({ latitude: 37.8, longitude: -122.4 }, '2026-12-24T20:00Z')).toBe(true);
});

it('gives nobody without a face the one of someone else', () => {
  const person = (id: string, emoji?: string) => ({
    ...{ id, zoneId: 'own', type: 'tupa.person', version: 1, deletedAt: null },
    ...{ createdAt: `2026-01-0${id}T00:00:00Z`, updatedAt: `2026-01-0${id}T00:00:00Z` },
    payload: { name: `Person ${id}`, ...(emoji && { emoji }) },
  });
  const records = [person('1', '🐳'), person('2'), person('3'), person('4', '🐨')];
  const { people } = readLibrary(records as unknown as Parameters<typeof readLibrary>[0]);
  const seen = people.map(({ emoji, face }) => emoji ?? face);
  expect(new Set(seen).size).toBe(4);
});
