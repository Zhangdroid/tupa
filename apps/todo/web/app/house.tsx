import { Icon, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useMemo, useState, type CSSProperties } from 'react';
import type { Line } from '../core/model';
import { sightOf } from '../core/sight';
import { useBoard } from './board';

const fewest = 4;
const most = 10;

/**
 * The house of today: a window for each thing, lit once it is done. It is a second way to tick, and
 * says nothing in words, because the lines below do.
 */
export function House({
  before,
  lines: now,
}: {
  /** Done earlier, so their lines are folded, and their windows only shine. */
  before: readonly Line[];
  lines: readonly Line[];
}) {
  const lines = [...before, ...now];
  const dark = usePrefersDark();
  const { tick } = useBoard();
  const [near, setNear] = useState(-1);
  const windows = lines.slice(0, most);
  // A small house has room for a few more things.
  const count = Math.max(windows.length, fewest);
  const across = count > 5 ? Math.ceil(count / 2) : count;
  // Only what is done is lit. What is still to do can just be seen.
  const light = windows.map(({ done }) => (done ? 1 : 0.24)).join();
  const lamps = useMemo(
    () =>
      light
        ? // On a free day the house just has its light on.
          Array.from({ length: count }, (_, at) =>
            Math.max(Number(light.split(',')[at] ?? 0), at === near ? 0.5 : 0),
          )
        : Array.from({ length: count }, () => 1),
    [count, light, near],
  );
  return (
    <Wall className="d-house" dark={dark} lamps={lamps}>
      <div
        className="t-arches"
        aria-hidden="true"
        data-rows={count > 5 ? 2 : 1}
        style={{ '--across': across } as CSSProperties}
        onPointerLeave={() => setNear(-1)}
      >
        {Array.from({ length: count }, (_, at) => {
          const line = windows[at];
          const opening = (
            <span className="t-opening" data-opening>
              {line && <Icon name={sightOf(line)} />}
            </span>
          );
          return line && !line.locked && at >= before.length ? (
            <button
              // A window stays where it is, and shows another thing when the list changes.
              key={`${count} ${at}`}
              type="button"
              tabIndex={-1}
              aria-label={line.title}
              data-first={line.done ? '' : undefined}
              onClick={() => tick(line, !line.done)}
              onPointerEnter={({ pointerType }) => pointerType === 'mouse' && setNear(at)}
            >
              {opening}
            </button>
          ) : (
            <div key={`${count} ${at}`}>{opening}</div>
          );
        })}
      </div>
    </Wall>
  );
}
