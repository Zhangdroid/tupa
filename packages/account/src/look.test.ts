import { expect, it } from 'vite-plus/test';
import { firstFace } from './faces';
import { lookOf } from './look';

it('puts a face that someone chose before their photo, and that before the first face', () => {
  const first = firstFace('someone');
  expect(lookOf('someone')).toMatchObject({ isChosen: false, face: first });
  expect(lookOf('someone', undefined, 'photo')).toMatchObject({ isChosen: true, face: first });
  expect(lookOf('someone', '🦊', 'photo')).toEqual({ isChosen: true, face: '🦊', tint: 'warm' });
});
