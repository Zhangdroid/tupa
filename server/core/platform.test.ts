import { expect, it } from 'vite-plus/test';
import { id } from './platform';

// The first record of a zone stands for the whole zone, also when a second one follows at once.
it('makes ids that sort in the order they were made', () => {
  const ids = Array.from({ length: 1000 }, id);
  expect([...ids].sort()).toEqual(ids);
});
