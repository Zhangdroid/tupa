import { useEffect, useRef } from 'react';
import { useCopy } from '../content';
import { WindowWall } from '../scene/windows';
import { Lines } from './Lines';

export const Apps = () => {
  const { apps } = useCopy();
  const count = apps.names.length;
  const canvas = useRef<HTMLCanvasElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const items = [...list.current!.children] as HTMLElement[];
    const columns = () => getComputedStyle(list.current!).gridTemplateColumns.split(' ').length;
    let wall: WindowWall;
    try {
      wall = new WindowWall(canvas.current!, count, columns, (levels) =>
        levels.forEach((level, i) => items[i]!.style.setProperty('--lit', level.toFixed(2))),
      );
    } catch {
      return;
    }
    Object.assign(window, { __wall: wall });
    const box = list.current!;
    const move = (e: PointerEvent) => wall.move(e.clientX, e.clientY);
    const leave = () => wall.leave();
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerdown', move);
    box.addEventListener('pointerleave', leave);
    return () => {
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerdown', move);
      box.removeEventListener('pointerleave', leave);
      wall.dispose();
    };
  }, [count]);
  return (
    <section className="apps" id="apps">
      <div className="wide">
        <h2>
          <Lines of={apps.title} />
        </h2>
        <p className="lead">{apps.lead}</p>
      </div>
      <div className="wall">
        <canvas ref={canvas} aria-hidden="true" />
        <ul ref={list}>
          {apps.names.map((name, i) => (
            <li key={i} data-first={i === 0 || undefined}>
              {name}
            </li>
          ))}
        </ul>
      </div>
      <p className="wide note">
        <b>{apps.first}</b> {apps.rest}
      </p>
    </section>
  );
};
