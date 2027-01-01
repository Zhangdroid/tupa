import { calm } from '@tupa/controls';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type PointerEvent,
  type WheelEvent,
} from 'react';

interface Options {
  /** The photo in the middle. */
  id: string;
  hasPrevious: boolean;
  hasNext: boolean;
  onStep: (step: 1 | -1) => void;
  onClose: () => void;
}
interface Point {
  x: number;
  y: number;
}
const largest = 6;
const slide = { duration: 260, easing: 'cubic-bezier(0.22, 0.9, 0.3, 1)' };

/**
 * Fingers and mouse on a photo: to the side for the next one, down to put it back, two fingers, a
 * double tap or the wheel to come closer.
 */
export function useGestures(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const track = useRef<HTMLDivElement>(null);
  const state = useRef({
    points: new Map<number, Point>(),
    way: undefined as 'side' | 'down' | 'pan' | 'pinch' | undefined,
    from: { x: 0, y: 0 },
    at: 0,
    zoom: 1,
    pan: { x: 0, y: 0 },
    pinch: { distance: 1, zoom: 1 },
    wheel: 0,
    isBusy: false,
    tap: { time: 0, x: 0, y: 0 },
  });

  const frame = () => track.current?.querySelector<HTMLElement>('[data-now] .ph-frame') ?? null;
  const place = (smooth = false) => {
    const { zoom, pan } = state.current;
    const element = frame();
    if (!element) return;
    // It never leaves the room it is in.
    const box = track.current!.getBoundingClientRect();
    const limit = (size: number, room: number) => Math.max(0, (size * zoom - room) / 2);
    const [x, y] = [limit(element.offsetWidth, box.width), limit(element.offsetHeight, box.height)];
    pan.x = Math.min(x, Math.max(-x, pan.x));
    pan.y = Math.min(y, Math.max(-y, pan.y));
    element.style.transition = smooth && !calm() ? 'transform 0.28s var(--t-ease-out)' : '';
    element.style.transform = zoom === 1 ? '' : `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
    track.current!.toggleAttribute('data-near', zoom > 1);
  };
  /** Comes closer to the point under the finger. */
  const zoomTo = (zoom: number, point: Point, smooth = false) => {
    const box = track.current!.getBoundingClientRect();
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const now = state.current;
    const next = Math.min(largest, Math.max(1, zoom));
    const grow = next / now.zoom;
    now.pan.x = (now.pan.x - (point.x - middle.x)) * grow + (point.x - middle.x);
    now.pan.y = (now.pan.y - (point.y - middle.y)) * grow + (point.y - middle.y);
    now.zoom = next;
    place(smooth);
  };

  // The next photo starts whole, in the middle, before it is painted.
  useLayoutEffect(() => {
    const now = state.current;
    now.zoom = 1;
    now.pan = { x: 0, y: 0 };
    now.isBusy = false;
    if (track.current) {
      track.current.style.transform = '';
      track.current.removeAttribute('data-near');
    }
    for (const element of track.current?.querySelectorAll<HTMLElement>('.ph-frame') ?? []) {
      element.style.transform = '';
      element.style.transition = '';
    }
  }, [options.id]);

  const slideTo = useMemo(
    () => async (step: 1 | -1 | 0, from: number) => {
      const now = state.current;
      const element = track.current;
      if (!element || now.isBusy) return;
      const { hasNext, hasPrevious, onStep } = latest.current;
      const goes = step === 1 ? hasNext : step === -1 && hasPrevious;
      const end = goes ? -step * element.offsetWidth : 0;
      now.isBusy = true;
      element.style.transform = `translateX(${end}px)`;
      if (!calm())
        await element
          .animate(
            [{ transform: `translateX(${from}px)` }, { transform: `translateX(${end}px)` }],
            slide,
          )
          .finished.catch(() => {});
      if (goes) onStep(step as 1 | -1);
      else now.isBusy = false;
    },
    [],
  );

  const drop = () => {
    const now = state.current;
    const { way, at } = now;
    now.way = undefined;
    now.at = 0;
    if (way === 'side') {
      const isFar = Math.abs(at) > Math.min(90, innerWidth * 0.18);
      void slideTo(isFar ? (at < 0 ? 1 : -1) : 0, at);
    } else if (way === 'down') {
      if (at > 90) return latest.current.onClose();
      const element = frame();
      if (!element) return;
      element.style.transition = calm() ? '' : 'transform 0.28s var(--t-ease-out)';
      element.style.transform = '';
    } else if (way === 'pinch' && now.zoom < 1.05) zoomTo(1, { x: 0, y: 0 }, true);
  };

  const bind = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const now = state.current;
      // A film has buttons of its own.
      if (event.button || now.isBusy || (event.target as Element).closest('video')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      now.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      now.from = { x: event.clientX, y: event.clientY };
      const [a, b] = [...now.points.values()];
      if (a && b) {
        now.way = 'pinch';
        now.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: now.zoom };
      }
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const now = state.current;
      const before = now.points.get(event.pointerId);
      if (!before) return;
      const point = { x: event.clientX, y: event.clientY };
      now.points.set(event.pointerId, point);
      const [dx, dy] = [point.x - now.from.x, point.y - now.from.y];
      if (now.way === 'pinch') {
        const [a, b] = [...now.points.values()];
        if (!a || !b) return;
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return zoomTo((now.pinch.zoom * distance) / now.pinch.distance, middle);
      }
      if (!now.way) {
        if (Math.hypot(dx, dy) < 8) return;
        now.way = now.zoom > 1 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'side' : 'down';
      }
      if (now.way === 'pan') {
        now.pan.x += point.x - before.x;
        now.pan.y += point.y - before.y;
        place();
      } else if (now.way === 'side') {
        const { hasNext, hasPrevious } = latest.current;
        // At the end of the wall it gives way a little, and comes back.
        now.at = (dx < 0 ? hasNext : hasPrevious) ? dx : dx / 4;
        track.current!.style.transform = `translateX(${now.at}px)`;
      } else {
        now.at = dy;
        const down = Math.max(0, dy);
        const element = frame();
        if (element)
          element.style.transform = `translate(${dx * 0.6}px, ${down}px) scale(${1 - Math.min(0.3, down / 1200)})`;
      }
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const now = state.current;
      if (!now.points.delete(event.pointerId)) return;
      const { way, tap } = now;
      if (!way) {
        const isSecond =
          event.timeStamp - tap.time < 320 &&
          Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 30;
        now.tap = { time: isSecond ? 0 : event.timeStamp, x: event.clientX, y: event.clientY };
        if (isSecond) zoomTo(now.zoom > 1 ? 1 : 2.5, { x: event.clientX, y: event.clientY }, true);
        return;
      }
      drop();
      const [left] = now.points.values();
      if (left) {
        now.from = left;
        now.way = now.zoom > 1 ? 'pan' : undefined;
      }
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      state.current.points.delete(event.pointerId);
      drop();
    },
    onWheel(event: WheelEvent<HTMLElement>) {
      const now = state.current;
      const point = { x: event.clientX, y: event.clientY };
      // A pinch on a trackpad arrives as a wheel with this key.
      if (event.ctrlKey) return zoomTo(now.zoom * Math.exp(-event.deltaY / 120), point);
      if (now.zoom > 1) {
        now.pan.x -= event.deltaX;
        now.pan.y -= event.deltaY;
        return place();
      }
      if (now.isBusy || Math.abs(event.deltaX) < Math.abs(event.deltaY)) return;
      now.wheel += event.deltaX;
      if (Math.abs(now.wheel) < 80) return;
      void slideTo(now.wheel > 0 ? 1 : -1, 0);
      now.wheel = 0;
    },
  };

  useEffect(() => {
    const element = track.current?.parentElement;
    // The browser would make the page larger, and React listens too late to stop it.
    const stop = (event: Event) => event.preventDefault();
    element?.addEventListener('wheel', stop, { passive: false });
    return () => element?.removeEventListener('wheel', stop);
  }, []);

  return {
    bind,
    track: useMemo(
      () => ({ ref: track, step: (step: 1 | -1) => void slideTo(step, 0) }),
      [slideTo],
    ),
  };
}
