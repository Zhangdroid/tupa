import { useEffect, useRef, useState } from 'react';
import { ACCESS, type Lang, useCopy, useLang } from '../content';
import { Picture } from '../icons';
import { drawMemory } from '../scene/atlas';
import { Lines } from './Lines';

const AGENTS = ['sparkle', 'chat-circle-dots', 'cpu', 'moon'];
const DATA = { trips: 'map-trifold', mail: 'envelope-simple', photos: 'image', bills: 'receipt' };
/** The memory that waits behind each door. */
const BEHIND = { trips: 1, mail: 2, photos: 0, bills: 3 };

const Memory = ({ index, lang }: { index: number; lang: Lang }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let closed = false;
    const paint = () => {
      if (!closed) drawMemory(canvas.current!, index, lang);
    };
    paint();
    void document.fonts.load('700 40px "WenYuan Rounded SC"', '3川').then(paint);
    return () => {
      closed = true;
    };
  }, [index, lang]);
  return <canvas ref={canvas} aria-hidden="true" />;
};

export const Agents = () => {
  const { agents } = useCopy();
  const lang = useLang();
  const [agent, setAgent] = useState(0);
  const [allowed, setAllowed] = useState({ trips: true, mail: true, photos: false, bills: false });
  const off = agent === agents.names.length - 1;
  return (
    <section className="wide" id="agents">
      <div className="agents-head">
        <div>
          <h2>
            <Lines of={agents.title} />
          </h2>
          <p className="lead">{agents.lead}</p>
        </div>
        <div className="minds" role="radiogroup" aria-label={agents.label}>
          {agents.names.map((name, i) => (
            <label key={name} data-on={i === agent || undefined}>
              <input type="radio" name="agent" checked={i === agent} onChange={() => setAgent(i)} />
              <Picture name={AGENTS[i]!} />
              {name}
            </label>
          ))}
        </div>
      </div>
      <div className="agents">
        <div className="doors" role="group" aria-label={agents.rights(agents.names[agent]!)}>
          {ACCESS.map((name) => {
            const open = allowed[name] && !off;
            return (
              <button
                key={name}
                type="button"
                role="switch"
                aria-checked={open}
                aria-label={agents.access[name]}
                disabled={off}
                data-open={open || undefined}
                onClick={() => setAllowed((now) => ({ ...now, [name]: !now[name] }))}
              >
                <span className="frame">
                  <span className="room">
                    <Memory index={BEHIND[name]} lang={lang} />
                  </span>
                  <span className="leaf">
                    <Picture name={DATA[name]} />
                    <i />
                  </span>
                </span>
                <span className="sill" />
                <span className="name">
                  <b>{agents.access[name]}</b>
                  <small>{open ? agents.open : agents.shut}</small>
                </span>
              </button>
            );
          })}
        </div>
        <ul className="talk" aria-live="polite">
          {agents.talk.map(({ ask, rules, missing }) => {
            const rule = off ? undefined : rules.find((r) => allowed[r.needs]);
            const say = off ? agents.off : (rule?.say ?? missing);
            return (
              <li key={ask} data-known={rule ? true : undefined}>
                <p className="me">{ask}</p>
                <div className="it" key={say}>
                  <p>{say}</p>
                  <small>
                    <Picture name={rule ? DATA[rule.needs] : off ? 'moon' : 'key'} />
                    {rule ? agents.from(agents.access[rule.needs]) : agents.shut}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="small">{agents.note}</p>
      </div>
    </section>
  );
};
