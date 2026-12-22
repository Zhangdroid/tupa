import { Card, RadioGroup } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import { HostStage } from '../scene/host-stage';
import { Lines } from './Lines';

export const Hosts = () => {
  const { hosts } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HostStage | null>(null);
  const [host, setHost] = useState('0');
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
    <section className="wide" id="home">
      <h2>
        <Lines of={hosts.title} />
      </h2>
      <p className="lead">{hosts.lead}</p>
      <Card className="hosts">
        <RadioGroup
          aria-label={hosts.label}
          items={hosts.places.map(({ name, note }, i) => ({
            value: String(i),
            label: (
              <>
                <b>{name}</b>
                <span>{note}</span>
              </>
            ),
          }))}
          value={host}
          onValueChange={(next) => {
            setHost(next);
            stage.current?.show(Number(next));
          }}
        />
        <canvas
          ref={canvas}
          role="img"
          aria-label={hosts.picture(hosts.places[Number(host)]!.name)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            stage.current?.lean(((e.clientX - box.left) / box.width) * 2 - 1);
          }}
          onPointerLeave={() => stage.current?.lean(0)}
        />
      </Card>
      <dl className="facts">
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
