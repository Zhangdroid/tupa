import { useEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import { HostStage } from '../scene/host-stage';
import { Lines } from './Lines';
import { Radios } from './Radios';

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
  return (
    <section className="hosts" id="home">
      <div className="wide split">
        <div>
          <h2>
            <Lines of={hosts.title} />
          </h2>
          <p className="lead">{hosts.lead}</p>
          <Radios
            className="places"
            label={hosts.label}
            options={hosts.places}
            value={host}
            onChange={(i) => {
              setHost(i);
              stage.current?.show(i);
            }}
          />
        </div>
        <canvas
          ref={canvas}
          role="img"
          aria-label={hosts.picture(hosts.places[host]!.name)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            stage.current?.lean(((e.clientX - box.left) / box.width) * 2 - 1);
          }}
          onPointerLeave={() => stage.current?.lean(0)}
        />
      </div>
      <dl className="wide facts">
        {hosts.facts.map((fact) => (
          <div key={fact.title}>
            <dt>{fact.title}</dt>
            <dd>{fact.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
