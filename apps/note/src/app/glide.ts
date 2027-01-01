import { calm } from '@tupa/controls';
import type { Editor } from '@tiptap/react';
import { useLayoutEffect, useRef } from 'react';

export const easing = 'cubic-bezier(0.3, 0.9, 0.25, 1)';

/** Pages that stay glide to their new place when others come or go, and new ones fade in. */
export function useGlide(content: unknown) {
  const wall = useRef<HTMLDivElement>(null);
  const places = useRef<Map<string, DOMRect>>(undefined);
  /** What is still on its way from the change before. */
  const moving = useRef<Animation[]>([]);
  /** Where the wall began before this change, also after something above it grew. */
  const top = useRef<number>(undefined);
  useLayoutEffect(() => {
    const all = [
      ...(wall.current?.querySelectorAll<HTMLElement>('[data-group], [data-note], h2') ?? []),
    ];
    const keyOf = ({ dataset, textContent }: HTMLElement) =>
      dataset.group ? `group ${dataset.group}` : (dataset.note ?? textContent);
    // The page may be on its way in, and scrolled. Only the way inside the wall counts.
    const read = () => {
      const base = wall.current?.getBoundingClientRect();
      return new Map(
        all.map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return [keyOf(one), new DOMRect(x - base!.x, y - base!.y, width, height)];
        }),
      );
    };
    const seen = read();
    for (const one of moving.current) one.cancel();
    const isUnderWay = moving.current.length > 0;
    moving.current = [];
    const next = isUnderWay ? read() : seen;
    const before = places.current;
    places.current = next;
    const above = wall.current?.parentElement;
    const watch = new ResizeObserver(() => (top.current = wall.current?.offsetTop));
    if (above) watch.observe(above);
    const stop = () => watch.disconnect();
    if (!before || calm()) return stop;
    const way = (top.current ?? 0) - (wall.current?.offsetTop ?? 0);
    if (way && top.current !== undefined)
      wall.current?.animate([{ transform: `translateY(${way}px)` }, { transform: 'none' }], {
        duration: 420,
        easing,
      });
    /** How far each part is from where it was seen last. */
    const ways = new Map(
      all.map((one) => {
        const [key, was] = [keyOf(one), before.get(keyOf(one))];
        const [to, now] = [next.get(key)!, seen.get(key)!];
        return [one, was && { x: was.x + now.x - 2 * to.x, y: was.y + now.y - 2 * to.y }] as const;
      }),
    );
    for (const [one, way] of ways) {
      if (!way) {
        one.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
        continue;
      }
      // What stands in a group already goes with it.
      const group = one.parentElement?.closest<HTMLElement>('[data-group]');
      const whole = group && ways.get(group);
      const [x, y] = [way.x - (whole?.x ?? 0), way.y - (whole?.y ?? 0)];
      if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5)
        moving.current.push(
          one.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
            duration: 420,
            easing,
          }),
        );
    }
    return stop;
  }, [content]);
  return wall;
}

/** Remembers where the lines stand. Called after a change, it lets them glide to their new places. */
export function rowsOf(editor: Editor) {
  // What is about the note stands below its words on a phone.
  const rowsNow = () => [
    ...editor.view.dom.children,
    ...editor.view.dom.querySelectorAll('li'),
    ...document.querySelectorAll('.n-page aside > *'),
  ];
  const cellsNow = () => [...editor.view.dom.querySelectorAll('th, td')];
  const place = (one: Element) => [one, one.getBoundingClientRect()] as const;
  const before = new Map([...rowsNow(), ...cellsNow()].map(place));
  const move = (one: Element, from: string) =>
    one.animate([{ transform: from }, { transform: 'none' }], { duration: 320, easing });
  return () => {
    if (calm()) return;
    // The height goes with the row or the whole table, so a cell only moves to the side.
    for (const [cells, axis] of [
      [rowsNow(), 'y'],
      [cellsNow(), 'x'],
    ] as const) {
      const ways = new Map(
        cells.map((one) => {
          const from = before.get(one)?.[axis];
          return [one, from === undefined ? 0 : from - one.getBoundingClientRect()[axis]] as const;
        }),
      );
      for (const [one, whole] of ways) {
        // A line of a list already goes with its list, or with the line that holds it.
        let above = one.parentElement;
        while (above && !ways.has(above)) above = above.parentElement;
        const way = whole - (above && before.has(one) ? ways.get(above)! : 0);
        if (Math.abs(way) > 0.5 && before.has(one))
          move(one, axis === 'y' ? `translateY(${way}px)` : `translateX(${way}px)`);
      }
    }
  };
}
