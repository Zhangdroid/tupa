import { addScene, IconButton } from '@tupa/controls';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import { ROWS, WindowWall } from '../scene/windows';
import { Lines } from './Lines';

export const Apps = () => {
  const { apps } = useCopy();
  const count = apps.names.length;
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const wall = useRef<WindowWall | null>(null);
  const [ends, setEnds] = useState({ start: true, end: false });
  useEffect(() => {
    const box = list.current!;
    const items = [...box.children] as HTMLElement[];
    const scene = new WindowWall(
      panel.current!,
      box,
      count,
      (levels) =>
        levels.forEach((level, i) => items[i]!.style.setProperty('--lit', level.toFixed(2))),
      (start, end) =>
        setEnds((now) => (now.start === start && now.end === end ? now : { start, end })),
    );
    wall.current = scene;
    Object.assign(window, { __wall: scene });
    const remove = addScene(panel.current!, scene, scene.isLive);
    const controller = new AbortController();
    const { signal } = controller;
    let drag: { id: number; from: number; x: number; time: number; speed: number } | null = null;
    let pulled = false;
    const area = box.parentElement!;
    area.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button) return;
        drag = { id: e.pointerId, from: e.clientX, x: e.clientX, time: e.timeStamp, speed: 0 };
        pulled = false;
        scene.move(e.clientX, e.clientY);
      },
      { signal },
    );
    area.addEventListener(
      'pointermove',
      (e) => {
        scene.move(e.clientX, e.clientY);
        if (!drag) return;
        if (!pulled) {
          if (Math.abs(e.clientX - drag.from) < 5) return;
          pulled = true;
          drag.x = e.clientX;
          area.setPointerCapture(drag.id);
          scene.hold(true);
        }
        const gap = Math.max(1, e.timeStamp - drag.time);
        drag.speed = drag.speed * 0.4 + ((e.clientX - drag.x) / gap) * 600;
        scene.pull(e.clientX - drag.x);
        drag.x = e.clientX;
        drag.time = e.timeStamp;
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      if (drag && pulled) {
        scene.hold(false);
        scene.pull(0, e.timeStamp - drag.time < 60 ? drag.speed : 0);
      }
      drag = null;
      if (e.pointerType !== 'mouse') scene.leave();
    };
    area.addEventListener('pointerup', release, { signal });
    area.addEventListener('pointercancel', release, { signal });
    area.addEventListener('pointerleave', () => scene.leave(), { signal });
    area.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
        e.preventDefault();
        scene.pull(-e.deltaX);
      },
      { signal, passive: false },
    );
    area.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'ArrowRight') scene.page(1);
        else if (e.key === 'ArrowLeft') scene.page(-1);
        else return;
        e.preventDefault();
      },
      { signal },
    );
    return () => {
      controller.abort();
      remove();
    };
  }, [count]);
  return (
    <section className="apps" id="apps" ref={panel}>
      <div className="apps-head">
        <div>
          <h2>
            <Lines of={apps.title} />
          </h2>
          <p className="lead">{apps.lead}</p>
        </div>
        <div className="arrows">
          <IconButton
            icon="down"
            label={apps.back}
            disabled={ends.start}
            onClick={() => wall.current?.page(-1)}
          />
          <IconButton
            icon="down"
            label={apps.next}
            disabled={ends.end}
            onClick={() => wall.current?.page(1)}
          />
        </div>
      </div>
      {/* The wall can be pulled, and the arrow keys move it too. */}
      <div className="wall" role="group" aria-label={apps.wall} tabIndex={0}>
        <ul
          ref={list}
          data-notext
          style={{ '--rows': ROWS, '--columns': Math.ceil(count / ROWS) } as CSSProperties}
        >
          {apps.names.map((name, i) => (
            <li key={i} data-first={i === 0 || undefined}>
              {name}
            </li>
          ))}
        </ul>
      </div>
      <p className="note">
        <b>{apps.first}</b> {apps.rest}
      </p>
    </section>
  );
};
