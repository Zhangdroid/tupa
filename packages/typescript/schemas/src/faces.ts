/** The faces that someone can choose in place of a photo, in every app. */
export const personFaces = [
  '🐧',
  '🌿',
  '😊',
  '🐱',
  '🦊',
  '🐻',
  '🌸',
  '☀️',
  '🐨',
  '🦋',
  '🌈',
  '🐸',
] as const;
export type PersonFace = (typeof personFaces)[number];

/** Someone who has not chosen yet looks the same in every app and on every device. */
export const firstFace = (id = '') => {
  let sum = 0;
  for (const letter of id) sum += letter.codePointAt(0)!;
  return personFaces[sum % personFaces.length]!;
};
