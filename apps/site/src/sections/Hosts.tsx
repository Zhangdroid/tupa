import { useRef, useState } from 'react';
import { useCopy } from '../content';
import still from '../models/house.webp';
import { Headline } from './Headline';
import { Words } from './Lines';
import { FilmThing, Suitcase } from './Things';
import { Places } from './Places';
import { useModel } from './useModel';

const ICONS = ['computer', 'nas', 'server', 'cloud'] as const;
const THINGS = [
  <Suitcase key="suitcase" />,
  <FilmThing key="phone" name="phone" />,
  <FilmThing key="padlock" name="padlock" />,
];

export const Hosts = () => {
  const { hosts } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useModel(canvas, still, { name: '__hosts' });
  const [host, setHost] = useState(0);
  const place = hosts.places[host]!;
  return (
    <section className="wide" id="home">
      <div className="hosts">
        <div>
          <Headline of={hosts.title} />
          <p className="t-lead">
            <Words of={hosts.lead} />
          </p>
          <Places
            of={hosts.places}
            icons={ICONS}
            label={hosts.label}
            value={host}
            onChange={(next) => {
              setHost(next);
              model.show(next);
            }}
            {...model.near}
          />
        </div>
        <div className="house">
          <canvas ref={canvas} role="img" aria-label={hosts.picture(place.name)} {...model.lean} />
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
