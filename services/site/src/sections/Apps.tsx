import { addScene } from '@tupa/controls';
import { useEffect, useRef } from 'react';
import { DEMO, pageHref } from '../address';
import { useCopy } from '../content';
import { expose } from '../scene/expose';
import { WindowWall } from '../scene/windows';
import { Headline } from './Headline';
import { Words } from './Lines';

export const Apps = () => {
  const { apps, demo } = useCopy();
  const panel = useRef<HTMLElement>(null);
  const wall = useRef<HTMLDivElement>(null);
  const scene = useRef<WindowWall | null>(null);
  const names = useRef(apps.names);
  useEffect(() => {
    const area = wall.current!;
    const view = new WindowWall(panel.current!, area, names.current);
    scene.current = view;
    expose('__wall', view);
    const remove = addScene(panel.current!, view, view.isLive);
    const controller = new AbortController();
    const { signal } = controller;
    let drag: { id: number; from: number; x: number; time: number; speed: number } | null = null;
    let pulled = false;
    const move = (e: PointerEvent) => view.move(e.clientX, e.clientY, e.pointerType === 'mouse');
    area.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button) return;
        drag = { id: e.pointerId, from: e.clientX, x: e.clientX, time: e.timeStamp, speed: 0 };
        pulled = false;
        move(e);
      },
      { signal },
    );
    area.addEventListener(
      'pointermove',
      (e) => {
        move(e);
        if (!drag) return;
        if (!pulled) {
          if (Math.abs(e.clientX - drag.from) < 5) return;
          pulled = true;
          drag.x = e.clientX;
          area.setPointerCapture(drag.id);
          view.hold(true);
        }
        const gap = Math.max(1, e.timeStamp - drag.time);
        drag.speed = drag.speed * 0.4 + ((e.clientX - drag.x) / gap) * 600;
        view.pull(e.clientX - drag.x);
        drag.x = e.clientX;
        drag.time = e.timeStamp;
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      if (drag && pulled) {
        view.hold(false);
        view.pull(0, e.timeStamp - drag.time < 60 ? drag.speed : 0);
      }
      drag = null;
      if (e.pointerType !== 'mouse') view.leave();
    };
    area.addEventListener('pointerup', release, { signal });
    area.addEventListener('pointercancel', release, { signal });
    area.addEventListener('pointerleave', () => view.leave(), { signal });
    area.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
        e.preventDefault();
        view.pull(-e.deltaX);
      },
      { signal, passive: false },
    );
    area.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'ArrowRight') view.page(1);
        else if (e.key === 'ArrowLeft') view.page(-1);
        else return;
        e.preventDefault();
      },
      { signal },
    );
    return () => {
      controller.abort();
      view.dispose();
      remove();
    };
  }, []);
  useEffect(() => {
    names.current = apps.names;
    scene.current?.setNames(apps.names);
  }, [apps.names]);
  return (
    <section className="apps" id="apps" ref={panel}>
      <div className="apps-head">
        <Headline of={apps.title} />
        <p className="t-lead">
          <Words of={apps.lead} />
        </p>
      </div>
      {/* The canvas draws the windows and their names. The list is for screen readers. */}
      <div className="wall" ref={wall} role="group" aria-label={apps.wall} tabIndex={0}>
        <ul>
          {apps.names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </div>
      <div className="note">
        <p>
          <b>{apps.first}</b> {apps.rest}
        </p>
        <span>
          <a href={pageHref('apps')}>{apps.all}</a>
          <a href={DEMO}>{demo}</a>
        </span>
      </div>
    </section>
  );
};
