import type { WorldWeather } from '@tupa/schemas/world';
import { memoryStore } from '@tupa/app-web/records';
import { describe, expect, it } from 'vite-plus/test';
import en from '../../shared/messages/en.json';
import zh from '../../shared/messages/zh-Hans.json';
import { createTrip, newStop, saveStop } from './actions';
import { brief, citiesOf, clockDifference } from './brief';
import { readTrip } from './model';
import { defaultTitle } from './title';

const here = 'America/Los_Angeles';
const weather: WorldWeather = {
  now: { temperature: 9, condition: 'partly-cloudy', daylight: true },
  days: [{ day: '2027-04-05', high: 17, low: 8, condition: 'rain' }],
  source: 'Test',
  sourceUrl: 'https://example.com',
};
const kyoto = { name: 'Kyoto', timeZone: 'Asia/Tokyo', latitude: 35, longitude: 135.8 };
const tokyo = { name: 'Tokyo', timeZone: 'Asia/Tokyo', latitude: 35.7, longitude: 139.7 };

async function trip(dates = { startDay: '2027-04-05', endDay: '2027-04-07' }) {
  const store = memoryStore();
  const { id } = await createTrip(store, {
    title: 'Spring',
    scene: 'tower',
    people: ['Lin'],
    details: { ...dates, destinations: [kyoto, tokyo], timeZone: 'Asia/Tokyo' },
  });
  const read = (now: Date) => readTrip(store.getSnapshot().records, id, now)!;
  const say = (at: string, sky?: WorldWeather) => {
    const now = new Date(at);
    return brief(read(now), now, { weather: sky, zone: here });
  };
  return { store, read, say };
}
const names = (lines: { text: string }[]) => lines.map(({ text }) => text);

describe('the greeting', () => {
  it('counts the days and tells the time there', async () => {
    const { say } = await trip();
    const lines = say('2027-03-24T00:00:00Z');
    expect(names(lines)).toEqual(['days', 'timeThere', 'ahead']);
    expect(lines[0]!.values).toMatchObject({ place: 'Kyoto', days: 12 });
    expect(lines[1]!.values.time).toBe('09:00');
    expect(lines[2]!.values.hours).toBe(16);
  });

  it('adds the weather only when it is known', async () => {
    const { say } = await trip();
    const lines = say('2027-04-04T00:00:00Z', weather);
    expect(names(lines)).toEqual(['tomorrow', 'timeThereWeather', 'arrival']);
    expect(lines[1]).toMatchObject({ celsius: 9, values: { condition: 'partly' } });
    expect(lines[2]).toMatchObject({ celsius: 17, values: { condition: 'rain' } });
  });

  it('greets from the place of the last plan, and names what comes next once it is on another day', async () => {
    const { store, read, say } = await trip();
    const add = (title: string, time: string, latitude: number, longitude: number) =>
      saveStop(store, read(new Date('2027-04-06T00:00:00Z')), {
        title,
        kind: 'activity',
        day: '2027-04-06',
        time,
        details: { latitude, longitude },
      });
    await add('Temple', '08:00', 35.01, 135.7);
    await add('Skytree', '15:00', 35.71, 139.8);
    const morning = say('2027-04-06T01:00:00Z');
    expect(names(morning)).toEqual(['hello.morning', 'timeNow']);
    expect(morning[0]!.values.place).toBe('Kyoto');
    const before = say('2027-04-05T01:00:00Z');
    expect(names(before)).toContain('nextTomorrow');
    expect(before[2]!.values).toMatchObject({ title: 'Temple', time: '08:00' });
    const evening = say('2027-04-06T09:00:00Z');
    expect(evening[0]).toMatchObject({ text: 'hello.evening', values: { place: 'Tokyo' } });
    expect(names(evening)).toContain('free');
  });

  it('does not guess a place when two are possible', async () => {
    const { say } = await trip();
    expect(names(say('2027-04-06T00:00:00Z'))).toEqual(['hello.plain', 'timeNow']);
  });

  it('welcomes back', async () => {
    const { say } = await trip();
    expect(names(say('2027-04-20T00:00:00Z'))).toEqual(['after']);
  });

  it('does not welcome back weeks later', async () => {
    const { store, read } = await trip();
    const { zoneId } = read(new Date());
    await store.write(zoneId, [
      newStop(
        { title: 'Temple', kind: 'activity', day: '2027-04-05', time: undefined },
        'Asia/Tokyo',
      ),
    ]);
    const say = (at: string) => brief(read(new Date(at)), new Date(at), { zone: here });
    expect(names(say('2027-04-20T00:00:00Z'))).toEqual(['after', 'afterCount']);
    expect(names(say('2027-06-20T00:00:00Z'))).toEqual(['afterCount']);
  });

  it('knows in which city each day is spent', async () => {
    const { store, read } = await trip();
    const now = new Date('2027-04-01T00:00:00Z');
    const cities = () =>
      read(now).days.map(({ day }) =>
        citiesOf(read(now), day)
          .map(({ name }) => name)
          .join(),
      );
    const add = (
      title: string,
      kind: 'activity' | 'train' | 'stay',
      day: string,
      time: string,
      [latitude, longitude]: [number, number],
      end?: string,
    ) =>
      saveStop(store, read(now), {
        title,
        kind,
        day,
        time,
        ...(end ? { endDay: end, endTime: '11:00' } : {}),
        details: { latitude, longitude },
      });
    expect(cities()).toEqual(['', '', '']);
    await add('Temple', 'activity', '2027-04-05', '08:00', [35.01, 135.7]);
    expect(cities()).toEqual(['Kyoto', 'Kyoto', 'Kyoto']);
    // Nobody said where the train goes, so the day after it has no city.
    await add('Train', 'train', '2027-04-06', '12:00', [34.98, 135.76]);
    expect(cities()).toEqual(['Kyoto', 'Kyoto', '']);
    await add('Hotel', 'stay', '2027-04-06', '16:00', [35.71, 139.8], '2027-04-08');
    expect(cities().slice(0, 3)).toEqual(['Kyoto', 'Tokyo', 'Tokyo']);
    // A day trip shows both, and ends where the night is.
    await add('Garden', 'activity', '2027-04-07', '09:00', [35.02, 135.76]);
    await add('Dinner', 'activity', '2027-04-07', '20:00', [35.7, 139.7]);
    expect(cities()[2]).toBe('Kyoto,Tokyo');
  });

  it('has the same sentences in every language', () => {
    const keys = (value: object): string[] =>
      Object.entries(value).flatMap(([key, item]) =>
        typeof item === 'object' ? keys(item as object).map((k) => `${key}.${k}`) : [key],
      );
    expect(keys(zh.brief)).toEqual(keys(en.brief));
    const tags = (text: string) =>
      [...text.matchAll(/<(\w+)>/g)].map((m) => m[1]!).sort((a, b) => a.localeCompare(b));
    for (const key of ['tomorrow', 'timeNowWeather', 'flight', 'free'] as const)
      expect(tags(zh.brief[key])).toEqual(tags(en.brief[key]));
  });
});

it('knows a half hour between two clocks', () => {
  const now = new Date('2027-01-05T00:00:00Z');
  expect(clockDifference('Asia/Kolkata', 'UTC', now)).toBe(330);
});

it('names a trip after its first place and its year', () => {
  expect(defaultTitle([tokyo, kyoto], '2027-01-02', here)).toBe('Tokyo 2027');
  expect(defaultTitle([tokyo], undefined, here, new Date('2026-12-22T00:00:00Z'))).toBe(
    'Tokyo 2026',
  );
  expect(defaultTitle([], '2027-01-02', here)).toBe('');
});
