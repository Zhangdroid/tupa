import { expect, it } from 'vite-plus/test';
import { meaningOf } from './meaning';

const photos = { names: ['Photos'], types: ['tupa.photo'] };
const bilder = { names: ['Fotos', 'Photos'], types: ['tupa.photo'] };
const zhaopian = { names: ['照片', 'Photos'], types: ['tupa.photo'] };
const now = new Date(2026, 11, 24);
const read = (text: string, kind = photos, language = 'en') => {
  const meaning = meaningOf(text, [kind], language, now);
  if (!meaning) return;
  const { also, says } = meaning;
  return { says, q: also.q, types: also.types, count: also.during?.length };
};
const types = photos.types;

it('reads a kind and a time out of the words', () => {
  expect(read('photos')).toEqual({ says: ['Photos'], types });
  expect(read('photo')).toEqual({ says: ['Photos'], types });
  expect(read('Photos of June 2026')).toEqual({ says: ['Photos', 'June 2026'], types, count: 1 });
  expect(read('kyoto photos 2025')).toEqual({
    says: ['Photos', '2025'],
    types,
    count: 1,
    q: 'kyoto',
  });
  expect(read('june')).toMatchObject({ says: ['June'], count: 64 });
  expect(read('jun 2026')).toMatchObject({ says: ['June 2026'], count: 1 });
});
it('knows the words of the person, and the English ones', () => {
  expect(read('Fotos im März', bilder, 'de')).toMatchObject({ says: ['Fotos', 'März'], types });
  expect(read('photos', bilder, 'de')).toMatchObject({ says: ['Fotos'] });
  expect(read('2026年6月的照片', zhaopian, 'zh-CN')).toEqual({
    says: ['照片', '2026年6月'],
    types,
    count: 1,
  });
  expect(read('京都照片', zhaopian, 'zh-CN')).toMatchObject({ says: ['照片'], q: '京都' });
});
it('knows last year and this week', () => {
  const during = (text: string, language = 'en') =>
    meaningOf(text, [photos, zhaopian], language, now)?.also.during?.[0];
  const span = (from: Date, to: Date) => ({ from: from.toISOString(), to: to.toISOString() });
  const lastYear = span(new Date(2025, 0, 1), new Date(2026, 0, 1));
  expect(during('photos from last year')).toEqual(lastYear);
  expect(during('去年的照片', 'zh-Hans')).toEqual(lastYear);
  expect(during('photos letztes Jahr', 'de')).toEqual(lastYear);
  // The 24th is a Thursday.
  const thisWeek = span(new Date(2026, 11, 21), new Date(2026, 11, 28));
  expect(during('这周的照片', 'zh-Hans')).toEqual(thisWeek);
  expect(during('本周的照片', 'zh-Hans')).toEqual(thisWeek);
  expect(during('昨天', 'zh-Hans')).toEqual(span(new Date(2026, 11, 23), new Date(2026, 11, 24)));
  expect(read('去年的照片', zhaopian, 'zh-Hans')).toEqual({
    says: ['照片', '去年'],
    types,
    count: 1,
  });
  expect(read('todays')).toBeUndefined();
});
it('knows a day the way the list writes it', () => {
  const during = (text: string, language = 'en') =>
    meaningOf(text, [photos, zhaopian], language, now)?.also.during;
  const day = {
    from: new Date(2026, 5, 20).toISOString(),
    to: new Date(2026, 5, 21).toISOString(),
  };
  for (const text of ['2026-06-20', 'June 20, 2026', 'photos Jun 20 2026', '20 June 2026'])
    expect(during(text)).toEqual([day]);
  expect(during('2026年6月20日', 'zh-Hans')).toEqual([day]);
  expect(during('6月20日', 'zh-Hans')).toContainEqual(day);
  expect(during('20. Juni 2026', 'de')).toEqual([day]);
  expect(during('Feb 29')?.every(({ from }) => new Date(from).getMonth() === 1)).toBe(true);
  expect(meaningOf('6月20日', [], 'zh-Hans', now)?.says).toEqual(['6月20日']);
  expect(during('top 10 photos 2026')).toHaveLength(1);
});
it('leaves plain words alone', () => {
  for (const text of ['kyoto', 'mar', 'dinner with mia', '12', 'ph'])
    expect(read(text)).toBeUndefined();
});
it('means whole months where the person is', () => {
  const { also } = meaningOf('june 2026', [], 'en', now)!;
  expect(also.during).toEqual([
    { from: new Date(2026, 5, 1).toISOString(), to: new Date(2026, 6, 1).toISOString() },
  ]);
});
