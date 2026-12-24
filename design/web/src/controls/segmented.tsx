import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { lens } from '../engine/materials';
import { calm, clamp, mix, smooth } from '../engine/motion';
import { drawLens, shapeOf } from '../engine/stage';
import { useControlled, useGlass, useLatest, useSpring } from '../hooks';

const PADDING = 4;

export interface Choice<T extends string> {
  value: T;
  label: ReactNode;
}

/** Turns a position, where 1.5 is the middle of the second segment, into pixels. */
export const toPixels = (edges: readonly number[], position: number) => {
  const segment = clamp(Math.floor(position), 0, edges.length - 2);
  return mix(edges[segment]!, edges[segment + 1]!, position - segment);
};

/** The other way around. */
export const toPosition = (edges: readonly number[], pixels: number) => {
  let segment = 0;
  while (segment < edges.length - 2 && pixels >= edges[segment + 1]!) segment++;
  const from = edges[segment]!;
  return segment + (pixels - from) / (edges[segment + 1]! - from || 1);
};

/** Segments are as wide as their labels need, so their edges come from the page. */
const edgesOf = (element: HTMLElement) => {
  const boxes = [...element.children].map((child) => child.getBoundingClientRect());
  return [...boxes.map(({ left }) => left), boxes.at(-1)?.right ?? 0];
};

interface SegmentsOptions {
  count: number;
  /** The selected position, or -1 for none. */
  index: number;
  onSelect: (index: number) => void;
  /** In the toolbar the selection fades as the add panel opens. This is how far it is open. */
  dockOpen?: () => number;
}

/** The moving selection, shared by the segmented control and the toolbar. */
export const useSegments = (
  ref: RefObject<HTMLElement | null>,
  { count, index, onSelect, dockOpen }: SegmentsOptions,
) => {
  const at = Math.max(0, index);
  const left = useSpring(at, 'lead');
  const right = useSpring(at + 1, 'lead');
  const lifted = useSpring(0, 'lift');
  const drag = useRef<{ x: number; offset: number; onSelected: boolean } | null>(null);
  const moved = useRef(false);
  const timer = useRef(0);
  const latest = useLatest({ count, index, onSelect });
  const opening = useLatest(dockOpen);
  const inDock = dockOpen !== undefined;
  const seen = useRef(index);

  const moveTo = useRef((from: number, to: number) => {
    const shift = from + to - left.target - right.target;
    const forward = shift > 2e-4;
    const backward = shift < -2e-4;
    right.to(to, backward ? 'trail' : 'lead');
    left.to(from, forward ? 'trail' : 'lead');
  }).current;

  useEffect(() => {
    if (seen.current === index) return;
    seen.current = index;
    if (index < 0 || moved.current) return;
    moveTo(index, index + 1);
    if (calm()) return;
    lifted.to(1);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!drag.current) lifted.to(0);
    }, 230);
  }, [index, lifted, moveTo]);

  useEffect(() => {
    const element = ref.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const positionOf = (event: PointerEvent) => toPosition(edgesOf(element), event.clientX);
    element.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button) return;
        moved.current = false;
        const { index: current } = latest.current;
        const position = positionOf(event);
        const onSelected = position >= current && position < current + 1;
        drag.current = {
          x: event.clientX,
          offset: onSelected ? position - current - 0.5 : 0,
          onSelected,
        };
        if (onSelected) lifted.to(1);
      },
      { signal },
    );
    addEventListener(
      'pointermove',
      (event) => {
        if (!drag.current) return;
        const { count: total, index: current, onSelect: select } = latest.current;
        const { x, offset, onSelected } = drag.current;
        if (!moved.current && onSelected && Math.abs(event.clientX - x) > 5) {
          moved.current = true;
          element.setPointerCapture(event.pointerId);
        }
        if (!moved.current) return;
        let center = positionOf(event) - offset;
        // Resist past either end.
        if (center < 0.5) center = 0.5 - (0.5 - center) ** 0.6 * 0.12;
        if (center > total - 0.5) center = total - 0.5 + (center - total + 0.5) ** 0.6 * 0.12;
        moveTo(center - 0.5, center + 0.5);
        const next = clamp(Math.round(center - 0.5), 0, total - 1);
        if (next !== current) select(next);
      },
      { signal },
    );
    const release = () => {
      if (!drag.current) return;
      drag.current = null;
      const wasMoved = moved.current;
      clearTimeout(timer.current);
      if (wasMoved) moveTo(latest.current.index, latest.current.index + 1);
      timer.current = window.setTimeout(() => lifted.to(0), wasMoved ? 90 : 160);
      // The click that ends a drag comes right after this and must not select anything.
      setTimeout(() => {
        moved.current = false;
      });
    };
    addEventListener('pointerup', release, { signal });
    addEventListener('pointercancel', release, { signal });

    const stop = drawLens(element, () => {
      if (latest.current.index < 0) return null;
      // It is drawn over the page, so it would show through what the page has put in front of it.
      if (getComputedStyle(element).visibility === 'hidden') return null;
      const [, y, , height, radius] = shapeOf(element);
      const edges = edgesOf(element);
      const at = (position: number) => toPixels(edges, position);
      let from = at(left.x) + PADDING;
      let to = at(right.x) - PADDING;
      if (to - from < 20) {
        const middle = (from + to) / 2;
        from = middle - 10;
        to = middle + 10;
      }
      // A stretched selection gets slightly thinner, like a pulled drop.
      const stretch = clamp(
        (to - from) / (at(right.target) - at(left.target) - 2 * PADDING),
        0.5,
        2,
      );
      const thickness = (height - 2 * PADDING) * (1 - 0.1 * clamp(stretch - 1));
      // Inside a tall control with smaller corners, round ends would cut into the label.
      const round = Math.min(thickness / 2, radius - PADDING);
      const item = lens(
        [from, y + height / 2 - thickness / 2, to - from, thickness, round],
        lifted.x,
        inDock ? { out: 4, opacity: 0.9 } : {},
      );
      const open = opening.current?.();
      return open === undefined ? item : { ...item, op: 1 - smooth(0, 0.4, open) };
    });
    return () => {
      controller.abort();
      clearTimeout(timer.current);
      stop();
    };
  }, [inDock, latest, left, lifted, moveTo, opening, ref, right]);

  /** Selects from a click, unless the click ended a drag. `again` also selects what is selected. */
  return (next: number, again = false) => {
    if (!moved.current && (again || next !== index)) onSelect(next);
  };
};

export interface SegmentedProps<T extends string> {
  items: readonly Choice<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  'aria-label': string;
  /** `large` has room for two lines in each segment. */
  size?: 'medium' | 'large';
  /** `track` sits on a card, `bar` directly on the page. */
  surface?: 'track' | 'bar';
  id?: string;
}

/**
 * One choice out of a few. The leading edge of the selection arrives first and the trailing edge
 * follows. The selection can also be dragged.
 */
export const Segmented = <T extends string>({
  items,
  value,
  defaultValue,
  onValueChange,
  size = 'medium',
  surface = 'track',
  ...props
}: SegmentedProps<T>) => {
  const [selected, setSelected] = useControlled<T | undefined>(
    value,
    defaultValue ?? items[0]?.value,
    (next) => {
      if (next !== undefined) onValueChange?.(next);
    },
  );
  const index = items.findIndex((item) => item.value === selected);
  const ref = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (next: number) => setSelected(items[next]?.value);
  const click = useSegments(ref, { count: items.length, index, onSelect: select });
  useGlass(ref, surface);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + items.length) % items.length;
    select(next);
    buttons.current[next]?.focus();
  };
  return (
    <div
      ref={ref}
      {...props}
      role="radiogroup"
      className={`t-segmented ${size === 'large' ? 't-large' : ''}`}
      data-glass={surface}
      onKeyDown={onKeyDown}
    >
      {items.map((item, position) => (
        <button
          key={item.value}
          ref={(button) => {
            buttons.current[position] = button;
          }}
          type="button"
          role="radio"
          aria-checked={position === index}
          tabIndex={position === Math.max(0, index) ? 0 : -1}
          onClick={() => click(position)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
};
