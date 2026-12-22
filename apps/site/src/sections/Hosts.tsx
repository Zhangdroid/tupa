import { useEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import { Picture } from '../icons';
import { HostStage } from '../scene/host-stage';
import { Lines } from './Lines';
import { Moving, Offline, Shelf } from './Sketches';

const ICONS = ['laptop', 'hard-drives', 'computer-tower', 'cloud'];
const SKETCHES = [Moving, Offline, Shelf];

export const Hosts = () => {
  const { hosts } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HostStage | null>(null);
  const [host, setHost] = useState(0);
  useEffect(() => {
    try {
      stage.current = new HostStage(canvas.current!);
      Object.assign(window, { __hosts: stage.current });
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
          <h2>
            <Lines of={hosts.title} />
          </h2>
          <p className="lead">{hosts.lead}</p>
          <div className="places" role="radiogroup" aria-label={hosts.label}>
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
                <Picture name={ICONS[i]!} />
                <span>
                  <b>{name}</b>
                  <span className="fold">
                    <span>{note}</span>
                  </span>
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
        {hosts.facts.map((fact, i) => {
          const Sketch = SKETCHES[i]!;
          return (
            <li key={fact.title}>
              <Sketch />
              <h3>{fact.title}</h3>
              <p>{fact.text}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
