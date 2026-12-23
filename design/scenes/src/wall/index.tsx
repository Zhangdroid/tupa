import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { createWall, type Plan } from './renderer';

export interface WallProps {
  /** How bright each opening is, from 0 to 1, in the order of the `data-opening` elements inside. */
  lamps: readonly number[];
  /** What lies in each opening. One thing is one small lit window, in even rows from the sill. */
  things?: readonly number[];
  /** The part of `things` that shines, from 0 to 1. The rest stays dim. Without it all of them do. */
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
   * with `data-band`, so that quiet stone lies behind it. An `img` with `data-view` in an opening, 1.5
   * times as tall as wide, becomes what one sees through it, in the grain of the wall.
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
  things = none,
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
  const counts = useMemo(() => things.join(), [things]);
  const bright = useMemo(() => given ?? things.map(() => 1), [given, things]);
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
    const pictures = [...box.querySelectorAll<HTMLImageElement>('img[data-view]')];
    const isLoaded = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0;
    const build = () => {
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
      const next = JSON.stringify(plan) + counts + pictures.map(isLoaded).join();
      if (next === shape) return;
      shape = next;
      const views = [...box.querySelectorAll('[data-opening]')].map((element) =>
        pictures.find((image) => element.contains(image) && isLoaded(image)),
      );
      wall.current?.build({ ...plan, views }, counts ? counts.split(',').map(Number) : []);
    };
    build();
    const observer = new ResizeObserver(build);
    observer.observe(box);
    for (const image of pictures) image.addEventListener('load', build);
    return () => {
      observer.disconnect();
      for (const image of pictures) image.removeEventListener('load', build);
    };
  }, [live, rim, counts, hangs]);

  useEffect(() => {
    wall.current?.show({ lamps, bright, ajar: door ?? 0 }, dark);
  }, [live, lamps, bright, door, dark]);

  return (
    <div ref={root} className={`t-wall ${className}`.trim()}>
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
