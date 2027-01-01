import { Face, useFace } from '@tupa/app-web/parts';
import { Avatar } from '@tupa/controls';
import type { Person } from '../core/model';

const seenAs = ({ name, emoji, face, zoneId, assetId, index }: Person) => ({
  ...{ name, emoji: emoji ?? face, zoneId, assetId, index, own: false },
});
export const FaceOf = ({ person }: { person: Person }) => <Face {...seenAs(person)} />;
/** Those who share a day, in one row. */
export const FacesOf = ({ people }: { people: readonly Person[] }) => (
  <span className="p-faces" aria-hidden="true">
    {people.slice(0, 3).map((person) => (
      <FaceOf key={person.id} person={person} />
    ))}
  </span>
);

const tints = ['sky', 'leaf', 'warm', 'lilac'] as const;
/** Someone at a window of the house. The wall draws them. */
export function AtWindow({ person }: { person: Person }) {
  const { photo, face } = useFace(seenAs(person), person.index);
  return <Avatar photo={photo} face={face} tint={tints[person.index % tints.length]} />;
}
