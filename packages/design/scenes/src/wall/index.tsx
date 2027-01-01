import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { createWall, type Plan } from './renderer';
import { viewIn } from './view';

export interface WallProps {
  /** How bright each opening is, from 0 to 1, in the order of the `data-opening` elements inside. */
  lamps: readonly number[];
  /** What lies in each opening. One thing is one small lit window, in even rows from the sill. */
  things?: readonly number[];
  /**
   * The part of `things` that shines, from 0 to 1. The rest stays dim, and so does the view in a
   * window where nothing shines. Without it all of them do.
   */
  bright?: readonly number[];
  /** Hangs a door in the first opening, from 0 (shut) to 1 (wide open). */
  door?: number | undefined;
  /** How far the stones crumble into the page, in pixels. */
  rim?: number;
  /** Whether the page is dark. */
  dark: boolean;
  className?: string;
  /**
   * The words and buttons on the wall. Mark each opening with `data-opening`, and each line of words
   * with `data-band`, so that quiet stone lies behind it. What is in an opening is drawn by the wall, in
   * its own grain: an `Icon` becomes its scene from `packages/design/scenes/views`, an `Avatar` someone at
   * the window, and an `img` with `data-view`, 1.5 times as tall as wide, the view through it.
   */
  children: ReactNode;
}

const calmQuery = '(prefers-reduced-motion: reduce)';
const none: readonly number[] = [];
const never = () => () => {};

/**
 * A stone wall with lit openings, for anything that people count or choose: what is kept, who has a
 * key, what is on. The elements inside decide where the openings are, so the page lays them out as
 * usual. It draws only while something changes.
 */
export function Wall({
  lamps,
  things: counted = none,
  bright: given,
  door,
  rim = 16,
  dark,
  className = '',
  children,
}: WallProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wall = useRef<ReturnType<typeof createWall>>(undefined);
  // The page that is written ahead of time knows no canvas.
  const live = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const counts = useMemo(() => counted.join(), [counted]);
  const bright = useMemo(() => given ?? counted.map(() => 1), [given, counted]);
  const hangs = door !== undefined;

  useLayoutEffect(() => {
    if (!live) return;
    const made = createWall(canvas.current!, () => matchMedia(calmQuery).matches);
    wall.current = made;
    root.current!.toggleAttribute('data-drawn', Boolean(made));
    return () => {
      wall.current = undefined;
      made?.close();
    };
  }, [live]);

  useLayoutEffect(() => {
    const box = root.current!;
    let shape = '';
    let seen: ReturnType<typeof viewIn>[] = [];
    let isOver = false;
    const build = () => {
      // A picture may arrive after the wall was laid out anew, and still knows the old counts.
      if (isOver) return;
      const all = box.getBoundingClientRect();
      if (!all.width || !all.height) return;
      const place = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        // The canvas reaches beyond the wall on three sides, for the stones that crumble.
        return { x: x - all.x + rim, y: y - all.y + rim, width, height };
      };
      const plan: Plan = {
        width: all.width + rim * 2,
        height: all.height + rim,
        wall: { left: rim, right: rim + all.width, top: rim, bottom: rim + all.height },
        rim,
        door: hangs,
        openings: [...box.querySelectorAll('[data-opening]')].map((element) => {
          const { x, y, width, height } = place(element);
          return { x: x + width / 2, bottom: y + height, width, height };
        }),
        bands: [
          ...new Map(
            [...box.querySelectorAll('[data-band]')].map((element) => {
              const { y, height } = place(element);
              return [Math.round(y), [y, height] as const];
            }),
          ).values(),
        ],
      };
      const views = [...box.querySelectorAll('[data-opening]')].map((opening) => {
        const view = viewIn(opening, build);
        opening.toggleAttribute('data-seen', Boolean(view));
        return view;
      });
      const next = JSON.stringify(plan) + counts;
      if (next === shape && views.every((view, at) => view === seen[at])) return;
      [shape, seen] = [next, views];
      wall.current?.build({ ...plan, views }, counts ? counts.split(',').map(Number) : []);
    };
    build();
    const observer = new ResizeObserver(build);
    observer.observe(box);
    // Another icon, face or photo changes no size.
    const changes = new MutationObserver(build);
    changes.observe(box, {
      ...{ subtree: true, childList: true, characterData: true },
      attributeFilter: ['src', 'data-icon'],
    });
    box.addEventListener('load', build, true);
    return () => {
      isOver = true;
      observer.disconnect();
      changes.disconnect();
      box.removeEventListener('load', build, true);
    };
  }, [live, rim, counts, hangs]);

  useEffect(() => {
    wall.current?.show({ lamps, bright, ajar: door ?? 0 }, dark);
  }, [live, lamps, bright, door, dark]);

  const lift = ({ target }: { target: EventTarget }) => {
    const openings = [...root.current!.querySelectorAll('[data-opening]')];
    const pressed = (target as Element).closest('a, button');
    wall.current?.lift(pressed ? openings.findIndex((one) => pressed.contains(one)) : -1);
  };
  return (
    <div
      ref={root}
      className={`t-wall ${className}`.trim()}
      onPointerOver={lift}
      onPointerLeave={() => wall.current?.lift(-1)}
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: `${-rim}px ${-rim}px 0`,
          width: `calc(100% + ${rim * 2}px)`,
          height: `calc(100% + ${rim}px)`,
          pointerEvents: 'none',
        }}
      />
      {children}
    </div>
  );
}
