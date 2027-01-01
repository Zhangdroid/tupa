import { expect, it } from 'vite-plus/test';
import { formatTime, usesHalfDays, weekStart } from '../../../design/web/src/controls/dates';
import { fixture } from '../../../../server/runtime/test-installation';
import { faces, firstFace, tintOf } from './faces';
import { homeCurrency, Preferences, regional, usesFahrenheit } from './preferences';

const browser = () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
  return { values, open: () => new Preferences(() => storage) };
};

it('brings a choice to the other devices of a person', async () => {
  const { client } = await fixture();
  const [phone, laptop] = [browser().open(), browser().open()];
  await phone.sync(client, 'me');
  phone.set('colors', 'dark');
  phone.set('clock', '24');
  expect(phone.waiting).toBe(true);
  await phone.sync(client, 'me');
  expect(phone.waiting).toBe(false);
  await laptop.sync(client, 'me');
  expect(laptop.values).toEqual({ colors: 'dark', clock: '24' });
  laptop.set('colors', undefined);
  await laptop.sync(client, 'me');
  await phone.sync(client, 'me');
  expect(phone.values).toEqual({ clock: '24' });
});

it('keeps a choice made offline across a restart, and does not undo others', async () => {
  const { client } = await fixture();
  const { open } = browser();
  const before = open();
  await before.sync(client, 'me');
  const offline = {
    settings: () => Promise.reject(new TypeError('offline')),
    changeSettings: () => Promise.reject(new TypeError('offline')),
  };
  before.set('language', 'zh-Hans');
  await expect(before.sync(offline, 'me')).rejects.toThrow('offline');
  await client.changeSettings({ colors: 'light' });
  const after = open();
  expect(after.values).toEqual({ language: 'zh-Hans' });
  await after.sync(client, 'me');
  expect(after.values).toEqual({ language: 'zh-Hans', colors: 'light' });
  expect(await client.settings()).toEqual({ language: 'zh-Hans', colors: 'light' });
});

it('does not lose a choice made while another is on its way', async () => {
  const { client } = await fixture();
  const device = browser().open();
  await device.sync(client, 'me');
  device.set('colors', 'dark');
  await device.sync(
    {
      settings: () => client.settings(),
      changeSettings: (changes) => {
        device.set('colors', 'light');
        device.set('clock', '12');
        return client.changeSettings(changes);
      },
    },
    'me',
  );
  expect(device.values).toEqual({ colors: 'light', clock: '12' });
  await device.sync(client, 'me');
  expect(await client.settings()).toEqual({ colors: 'light', clock: '12' });
});

it('fills gaps with choices from before the first sign-in, and never those of someone else', async () => {
  const { client } = await fixture();
  await client.changeSettings({ colors: 'light', 'trip.map': 'apple' });
  const device = browser().open();
  device.set('colors', 'dark');
  device.set('language', 'en');
  await device.sync(client, 'me');
  expect(device.values).toEqual({ colors: 'light', language: 'en' });
  const { client: other } = await fixture();
  device.set('clock', '24');
  await device.sync(other, 'someone else');
  expect(device.values).toEqual({});
  expect(await other.settings()).toEqual({});
  expect(await client.settings()).toEqual({ colors: 'light', language: 'en', 'trip.map': 'apple' });
});

it('leaves everything alone when the person changes meanwhile, or a value is unknown', async () => {
  const { client } = await fixture();
  const device = browser().open();
  await client.changeSettings({ colors: 'sepia', clock: '24' });
  await device.sync(client, 'me', () => false);
  expect(device.values).toEqual({});
  await device.sync(client, 'me');
  expect(device.values).toEqual({ clock: '24' });
  expect((await client.settings()).colors).toBe('sepia');
});

it('writes the choices into the language tag that dates and controls read', () => {
  expect(regional('en', {}, ['zh-CN', 'en-GB'])).toBe('en-GB');
  const own = regional('en', { clock: '24', weekStart: 'monday', temperature: 'celsius' }, [
    'en-US',
  ]);
  expect(own).toBe('en-US-u-fw-mon-hc-h23-mu-celsius');
  expect(new Intl.DateTimeFormat(own).format(new Date(2027, 2, 4))).toBe('3/4/2027');
  expect([weekStart('en-US'), weekStart(own)]).toEqual([0, 1]);
  expect([usesHalfDays('en-US'), usesHalfDays(own)]).toEqual([true, false]);
  expect(formatTime('21:05', own)).toBe('21:05');
  expect(formatTime('00:05', own)).toBe('00:05');
  expect([usesFahrenheit('en-US'), usesFahrenheit('zh-Hans'), usesFahrenheit(own)]).toEqual([
    true,
    false,
    false,
  ]);
  const twelve = regional('zh-Hans', { clock: '12', weekStart: 'sunday' }, ['zh-CN']);
  expect([weekStart(twelve), usesHalfDays(twelve)]).toEqual([0, true]);
});

it('starts amounts in the chosen currency, or that of the region', () => {
  expect(homeCurrency({}, ['zh-CN', 'en-US'])).toBe('CNY');
  expect(homeCurrency({}, ['zh', 'en-US'])).toBe('USD');
  expect(homeCurrency({}, ['zh-Hans'])).toBe('CNY');
  expect(homeCurrency({}, ['de-AT'])).toBe('EUR');
  expect(homeCurrency({}, ['en-ZA'])).toBe('USD');
  expect(homeCurrency({ currency: 'USD' }, ['zh-CN'])).toBe('USD');
});

it('gives everyone the same face everywhere until they choose one', () => {
  expect(firstFace('a')).toBe(faces[97 % 12]);
  expect(firstFace('ab')).toBe(faces[(97 + 98) % 12]);
  expect(faces).toContain(firstFace(undefined));
  expect(tintOf('🐧')).toBe('sky');
});

it('brings the chosen face to the other devices, and drops one it does not know', async () => {
  const { client } = await fixture();
  const [phone, laptop] = [browser().open(), browser().open()];
  await phone.sync(client, 'me');
  phone.set('face', '🦊');
  await phone.sync(client, 'me');
  await laptop.sync(client, 'me');
  expect(laptop.values).toEqual({ face: '🦊' });
  await client.changeSettings({ face: 'a word' });
  await laptop.sync(client, 'me');
  expect(laptop.values).toEqual({});
});
