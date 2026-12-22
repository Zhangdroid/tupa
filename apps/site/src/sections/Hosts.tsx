import { Niche } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import still from '../models/house.webp';
import { expose } from '../scene/expose';
import { HostStage } from '../scene/host-stage';
import { Lines, Words } from './Lines';
import { FilmThing, Suitcase } from './Things';
import { useStill } from './useStill';

const ICONS = ['computer', 'nas', 'server', 'cloud'] as const;
const THINGS = [
  <Suitcase key="suitcase" />,
  <FilmThing key="phone" name="phone" />,
  <FilmThing key="padlock" name="padlock" />,
];

export const Hosts = () => {
  const { hosts } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HostStage | null>(null);
  useStill(canvas, still);
  const [host, setHost] = useState(0);
  useEffect(() => {
    try {
      stage.current = new HostStage(canvas.current!);
      expose('__hosts', stage.current);
    } catch {
      return;
    }
    return () => stage.current?.dispose();
  }, []);
  const place = hosts.places[host]!;
  return (
    <section className="wide" id="home">
      <div className="hosts">
        <div>
          <h2 className="t-title">
            <Lines of={hosts.title} />
          </h2>
          <p className="t-lead">
            <Words of={hosts.lead} />
          </p>
          <div
            className="places"
            role="radiogroup"
            aria-label={hosts.label}
            onPointerEnter={() => stage.current?.prepare()}
            onFocus={() => stage.current?.prepare()}
          >
            {hosts.places.map(({ name, note }, i) => (
              <label key={name} data-on={i === host || undefined}>
                <input
                  type="radio"
                  name="host"
                  checked={i === host}
                  onChange={() => {
                    setHost(i);
                    stage.current?.show(i);
                  }}
                />
                <Niche icon={ICONS[i]!} lit={i === host} />
                <span>
                  <b>{name}</b>
                  <small>{note}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="house">
          <canvas
            ref={canvas}
            role="img"
            aria-label={hosts.picture(place.name)}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              stage.current?.lean(((e.clientX - box.left) / box.width) * 2 - 1);
            }}
            onPointerLeave={() => stage.current?.lean(0)}
          />
          {/* The number plate of the house */}
          <p className="plate" aria-live="polite">
            <small>{hosts.address}</small>
            <b key={place.address}>{place.address}</b>
          </p>
        </div>
      </div>
      <ul className="facts">
        {hosts.facts.map(({ title, text }, i) => (
          <li key={title}>
            {THINGS[i]}
            <h3 className="t-heading">{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
};
