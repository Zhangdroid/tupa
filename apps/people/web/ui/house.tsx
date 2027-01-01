import { useNavigate } from '@tanstack/react-router';
import { usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { soon, type Coming, type Person } from '../core/model';
import { AtWindow } from './face';

const fewest = 4;
const most = 10;

/** Chinese, Japanese and Korean letters are twice as wide. */
const width = (text: string) =>
  Array.from(text).reduce((all, one) => all + (one > '\u1100' ? 2 : 1), 0);
/** The first name, unless two share it. A name too long for a window gives way to who they are. */
const shortNames = (people: readonly Person[]) => {
  // “Mrs.” alone names nobody.
  const first = people.map(({ name }) => /^[^\s.]+(?=\s)/.exec(name)?.[0] ?? name);
  return people.map(({ name, relationship }, at) => {
    const own = first.filter((one) => one === first[at]).length > 1 ? name : first[at]!;
    return [own, relationship].find((one) => one && width(one) <= 14) ?? '';
  });
};

/** Someone alone at a lit window, when their day is near. */
export function LitWindow({ person }: { person: Person }) {
  return (
    <Wall className="p-lit" dark={usePrefersDark()} lamps={lit}>
      <div className="t-arches" aria-hidden="true" style={{ '--across': 1 } as CSSProperties}>
        <div>
          <span className="t-opening" data-opening>
            <AtWindow person={person} />
          </span>
        </div>
      </div>
    </Wall>
  );
}
const lit = [1];

/**
 * Everyone at a window of one house, whoever has a day soon with the light on. It is a second way to
 * open someone.
 */
export function House({
  people,
  days,
}: {
  people: readonly Person[];
  /** Every day ahead, the next one first. */
  days: readonly Coming[];
}) {
  const dark = usePrefersDark();
  const navigate = useNavigate();
  const [near, setNear] = useState(-1);
  // Whoever has just come in turns on the light for a moment.
  const [known, setKnown] = useState(() => new Set(people.map(({ id }) => id)));
  const newest = people.findLast(({ id }) => !known.has(id))?.id;
  useEffect(() => {
    const timer = setTimeout(
      () => setKnown(new Set(people.map(({ id }) => id))),
      newest ? 2600 : 0,
    );
    return () => clearTimeout(timer);
  }, [people, newest]);
  const left = new Map(
    days.flatMap(({ people, left }) => people.map(({ id }) => [id, left] as const)).toReversed(),
  );
  const at = ({ id }: Person) => left.get(id) ?? Infinity;
  const windows = people.toSorted((a, b) => at(a) - at(b)).slice(0, most);
  const next = Math.min(...windows.map(at));
  const count = Math.max(windows.length, fewest);
  const names = shortNames(windows);
  const fresh = windows.findIndex(({ id }) => id === newest);
  const across = count > 5 ? Math.ceil(count / 2) : count;
  // The next one has the whole light. The others just can be seen, or have a little of it.
  const light = windows
    .map((one) => (at(one) === next && next < Infinity ? 1 : at(one) <= soon ? 0.6 : 0.3))
    .join();
  const lamps = useMemo(
    () =>
      Array.from({ length: count }, (_, at) =>
        Math.max(Number(light.split(',')[at] || 0.1), at === fresh ? 1 : at === near ? 0.7 : 0),
      ),
    [count, light, near, fresh],
  );
  return (
    <Wall className="p-house" dark={dark} lamps={lamps}>
      <div
        className="t-arches"
        aria-hidden="true"
        data-rows={count > 5 ? 2 : 1}
        style={{ '--across': across } as CSSProperties}
        onPointerLeave={() => setNear(-1)}
      >
        {Array.from({ length: count }, (_, at) => {
          const person = windows[at];
          const opening = (
            <span className="t-opening" data-opening>
              {person && <AtWindow person={person} />}
            </span>
          );
          return person ? (
            <button
              // The window stays, and someone else comes to it.
              key={at}
              type="button"
              tabIndex={-1}
              aria-label={person.name}
              onClick={() => void navigate({ to: '/$personId', params: { personId: person.id } })}
              onPointerEnter={({ pointerType }) => pointerType === 'mouse' && setNear(at)}
            >
              {opening}
              <span className="t-band p-who" data-band>
                {names[at]}
              </span>
            </button>
          ) : (
            <div key={at}>{opening}</div>
          );
        })}
      </div>
    </Wall>
  );
}
