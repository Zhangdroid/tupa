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
