import { addScene } from '@tupa/controls';
import { useEffect, useRef } from 'react';
import { useCopy } from '../content';
import { WindowWall } from '../scene/windows';
import { Lines } from './Lines';

export const Apps = () => {
  const { apps } = useCopy();
  const count = apps.names.length;
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = list.current!;
    const items = [...box.children] as HTMLElement[];
    const wall = new WindowWall(panel.current!, box, count, (levels) =>
      levels.forEach((level, i) => items[i]!.style.setProperty('--lit', level.toFixed(2))),
    );
    Object.assign(window, { __wall: wall });
    const remove = addScene(panel.current!, wall, wall.isLive);
    const controller = new AbortController();
    const { signal } = controller;
    const move = (e: PointerEvent) => wall.move(e.clientX, e.clientY);
    box.addEventListener('pointermove', move, { signal });
    box.addEventListener('pointerdown', move, { signal });
    box.addEventListener('pointerleave', () => wall.leave(), { signal });
    return () => {
      controller.abort();
      remove();
    };
  }, [count]);
  return (
    <section className="apps" id="apps" ref={panel}>
      <div>
        <h2>
          <Lines of={apps.title} />
        </h2>
        <p className="lead">{apps.lead}</p>
      </div>
      <div className="wall">
        <ul ref={list} data-notext>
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
