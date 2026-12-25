import { expect, it } from 'vite-plus/test';
import { isSlip, maySlip, meantIn, rightWords, slips } from './similar';

it.each([
  ['koyto', 'kyoto'],
  ['kyto', 'kyoto'],
  ['kyooto', 'kyoto'],
  ['kyots', 'kyoto'],
  ['yokto', 'yokt'],
  ['cafe', 'café'],
])('takes “%s” for “%s”', (typed, meant) => {
  expect(isSlip(typed, meant)).toBe(true);
  const like = slips(typed).map(
    (one) => new RegExp(`^${one.replaceAll('%', '.*').replaceAll('_', '.')}$`, 'u'),
  );
  expect(like.some((one) => one.test(`a trip to ${meant} in may`))).toBe(true);
});

it.each([
  ['kyoto', 'kyoto'],
  ['kyoto', 'tokyo'],
  ['lisbon', 'london'],
])('does not take “%s” for “%s”', (typed, meant) => {
  expect(isSlip(typed, meant)).toBe(false);
});

it('leaves short words, numbers and Chinese alone', () => {
  expect(['uji', 'mu523', '清水寺清水', 'a_bc%'].filter(maySlip)).toEqual([]);
});

it('takes the word that most texts have', () => {
  expect(meantIn(['the boat', 'a boot', 'two boot, boot', 'boat boat'], 'booat')).toBe('boat');
  expect(meantIn(['nothing like it'], 'kyoto')).toBeUndefined();
});

it('puts only the words right that are nowhere', () => {
  const texts = ['hotel in kyoto', 'dinner in pontocho'];
  expect(rightWords(texts, ['hotel', 'koyto'])).toBe('hotel kyoto');
  expect(rightWords(texts, ['ponto', 'dinenr'])).toBe('ponto dinner');
  expect(rightWords(texts, ['hotel', 'dinner'])).toBeUndefined();
  expect(rightWords(texts, ['dinenr', 'elephant'])).toBeUndefined();
});
