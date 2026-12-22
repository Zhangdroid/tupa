/**
 * What stands for a person who has no photo, and the soft color behind it. The iPhone apps have the
 * same list in `packages/account-apple/Sources/TupaAccount/Face.swift`.
 */
const tints = {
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
} as const;
export type PersonFace = keyof typeof tints;
export const faces = Object.keys(tints) as PersonFace[];
export const tintOf = (face: PersonFace) => tints[face];

/** Someone who has not chosen yet looks the same in every app and on every device. */
export const firstFace = (id = '') => {
  let sum = 0;
  for (const letter of id) sum += letter.codePointAt(0)!;
  return faces[sum % faces.length]!;
};
