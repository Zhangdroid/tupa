import { Face } from '@tupa/app-web/parts';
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
