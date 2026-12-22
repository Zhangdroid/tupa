import { expect, it } from 'vite-plus/test';
import { fileSize } from './people';

it('writes a size as people know it from their files', () => {
  const sizes = [14, 999_600, 3_400_000, 34_000_000, 2_000_000_000];
  expect(sizes.map((size) => fileSize(size, 'en-US'))).toEqual([
    '14 byte',
    '1 MB',
    '3.4 MB',
    '34 MB',
    '2 GB',
  ]);
});
