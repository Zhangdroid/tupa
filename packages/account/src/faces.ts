import { firstFace, type PersonFace, personFaces } from '@tupa/schemas/faces';

/**
 * What stands for a person who has no photo, and the soft color behind it. The iPhone apps have the
 * same list in `packages/account-apple/Sources/TupaAccount/Face.swift`.
 */
const tints: Record<PersonFace, 'sky' | 'leaf' | 'warm' | 'lilac'> = {
  '🐧': 'sky',
  '🌿': 'leaf',
  '😊': 'warm',
  '🐱': 'warm',
  '🦊': 'warm',
  '🐻': 'warm',
  '🌸': 'lilac',
  '☀️': 'warm',
  '🐨': 'leaf',
  '🦋': 'lilac',
  '🌈': 'lilac',
  '🐸': 'leaf',
};
export { firstFace, type PersonFace };
export const faces = personFaces;
export const tintOf = (face: PersonFace) => tints[face];
