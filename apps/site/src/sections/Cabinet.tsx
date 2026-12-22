import { calm } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import type { Access } from '../content';
import film0 from '../models/cabinet-film-0.webp';
import film1 from '../models/cabinet-film-1.webp';
import film2 from '../models/cabinet-film-2.webp';
import film3 from '../models/cabinet-film-3.webp';
import shut from '../models/cabinet.webp';
import films from '../models/films.json';
import { Film, onArrival } from '../scene/film';

const { size, count, strips } = films.cabinet;
const SHEETS = [film0, film1, film2, film3];
const [WIDTH = 0, HEIGHT = 0] = size;
const WIDE = count - 1;
/** A door under the pointer moves a little, to show that it can be used. These frames are sharp. */
const AJAR = 2;
const NOT_WIDE = 21;
/** How hard a door is pulled to its place. */
const PULL = 10.5;

export interface Door {
  name: Access;
  label: string;
  open: boolean;
}

/** A cabinet with four doors. Each door is a small film that can stop and turn back anywhere. */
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
  const wanted = useRef<number[]>([0, 0, 0, 0]);
  const run = useRef<() => void>(undefined);
  const [near, setNear] = useState<Access>();
  useEffect(() => {
    const element = canvas.current!;
    const c = element.getContext('2d')!;
    const leaves = strips.map((strip, i) => ({
      film: new Film({ ...strip, count, src: SHEETS[i]! }),
      at: 0,
      speed: 0,
    }));
    let frame = 0;
    let last = 0;
    let seen = false;
    let loaded = false;
    let closed = false;
    const tick = (now: number) => {
      const dt = Math.min(0.04, Math.max(0.001, (now - last) / 1000));
      last = now;
      let moving = false;
      leaves.forEach((leaf, i) => {
        const to = wanted.current[i]!;
        if (leaf.at === to && !leaf.speed) return;
        if (calm()) leaf.at = to;
        else {
          /* The exact way of a door that is pulled and damped just enough not to swing back. */
          const gap = leaf.at - to;
          const push = leaf.speed + PULL * gap;
          const fade = Math.exp(-PULL * dt);
          leaf.at = to + (gap + push * dt) * fade;
          leaf.speed = (leaf.speed - PULL * push * dt) * fade;
        }
        if (calm() || (Math.abs(leaf.at - to) < 0.02 && Math.abs(leaf.speed) < 0.3)) {
          leaf.at = to;
          leaf.speed = 0;
        } else moving = true;
        leaf.film.draw(c, leaf.at);
      });
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    run.current = () => {
      if (!seen || !loaded || frame || closed) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const load = async () => {
      const picture = Object.assign(new Image(), { src: shut });
      await picture.decode();
      if (closed) return;
      c.drawImage(picture, 0, 0);
      await Promise.all(leaves.map(({ film }) => film.load()));
      loaded = true;
      run.current!();
    };
    const stop = onArrival(
      element,
      () => void load().catch(() => {}),
      () => {
        seen = true;
        run.current!();
      },
    );
    return () => {
      closed = true;
      stop();
      cancelAnimationFrame(frame);
      for (const { film } of leaves) film.dispose();
    };
  }, []);
  useEffect(() => {
    wanted.current = doors.map(({ name, open }) => {
      if (name !== near || disabled) return open ? WIDE : 0;
      return open ? NOT_WIDE : AJAR;
    });
    run.current?.();
  }, [doors, near, disabled]);
  return (
    <div className="cabinet" role="group" aria-label={label}>
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-hidden="true" />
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
