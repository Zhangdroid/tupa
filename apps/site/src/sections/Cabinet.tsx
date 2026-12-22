import { calm } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import type { Access } from '../content';
import cabinet from '../models/cabinet.webp';

/** The picture holds this many frames, one under the other, from closed to wide open. */
const FRAMES = 9;
const SIZE = 960;
/** Where one row of doors ends and the next begins. */
const SPLIT = 0.545;
const SECONDS = 0.62;
/** A door under the pointer moves by one frame, to show that it can be used. */
const AJAR = 1 - (1 - 1 / (FRAMES - 1)) ** (1 / 2.4);
const NOT_WIDE = 1 - (1 / (FRAMES - 1)) ** (1 / 2.4);

export interface Door {
  name: Access;
  label: string;
  open: boolean;
}

/** A cabinet with four doors, two in each row. Each door has a frame of its own. */
export const Cabinet = ({
  label,
  doors,
  disabled,
  onToggle,
}: {
  label: string;
  doors: Door[];
  disabled: boolean;
  onToggle: (name: Access) => void;
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wanted = useRef<number[]>([]);
  const [near, setNear] = useState<Access>();
  const run = useRef<() => void>(undefined);
  useEffect(() => {
    const c = canvas.current!.getContext('2d')!;
    const picture = new Image();
    const at = doors.map(() => 0);
    let frame = 0;
    let last = 0;
    let seen = false;
    const draw = () => {
      c.clearRect(0, 0, SIZE, SIZE);
      at.forEach((x, i) => {
        /* A door swings fast at first and then settles. */
        const place = (1 - (1 - x) ** 2.4) * (FRAMES - 1);
        const [left, top] = [(i % 2) * (SIZE / 2), i > 1 ? SIZE * SPLIT : 0];
        const [w, h] = [SIZE / 2, i > 1 ? SIZE * (1 - SPLIT) : SIZE * SPLIT];
        const first = Math.floor(place);
        for (const [index, alpha] of [
          [first, 1],
          [first + 1, place - first],
        ] as const) {
          if (alpha < 0.01 || index >= FRAMES) continue;
          c.globalAlpha = alpha;
          const size = picture.naturalWidth / SIZE;
          const y = (index * SIZE + top) * size;
          c.drawImage(picture, left * size, y, w * size, h * size, left, top, w, h);
        }
      });
      c.globalAlpha = 1;
    };
    const tick = (now: number) => {
      const step = calm() ? 1 : Math.min(0.05, (now - last) / 1000) / SECONDS;
      last = now;
      let moving = false;
      at.forEach((x, i) => {
        const to = wanted.current[i]!;
        at[i] = to > x ? Math.min(to, x + step) : Math.max(to, x - step);
        moving ||= at[i] !== to;
      });
      draw();
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    run.current = () => {
      if (!seen || frame || !picture.naturalWidth) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    picture.onload = () => {
      draw();
      run.current!();
    };
    /* The first doors open once someone is there to see it. */
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen = true;
        watcher.disconnect();
        run.current!();
      },
      { threshold: 0.45 },
    );
    const soon = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        picture.src = cabinet;
        soon.disconnect();
      },
      { rootMargin: '900px' },
    );
    watcher.observe(canvas.current!);
    soon.observe(canvas.current!);
    return () => {
      watcher.disconnect();
      soon.disconnect();
      cancelAnimationFrame(frame);
    };
    // The doors keep their number and order.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    wanted.current = doors.map(({ name, open }) => {
      if (name !== near || disabled) return open ? 1 : 0;
      return open ? NOT_WIDE : AJAR;
    });
    run.current?.();
  }, [doors, near, disabled]);
  return (
    <div className="cabinet" role="group" aria-label={label}>
      <canvas ref={canvas} width={SIZE} height={SIZE} aria-hidden="true" />
      {doors.map(({ name, label: text, open }) => (
        <button
          key={name}
          type="button"
          role="switch"
          aria-checked={open}
          disabled={disabled}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setNear(name)}
          onPointerLeave={() => setNear(undefined)}
          onClick={() => {
            setNear(undefined);
            onToggle(name);
          }}
        >
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
};
