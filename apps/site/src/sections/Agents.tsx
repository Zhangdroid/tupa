import { Icon } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { ACCESS, type Access, type Lang, useCopy, useLang } from '../content';
import { drawMemory } from '../scene/atlas';
import { Cabinet } from './Cabinet';
import { Lines } from './Lines';

const AGENTS = ['spark', 'chat', 'chip', 'night'] as const;
/** The memory that waits behind each door. */
const BEHIND: Record<Access, number> = { trips: 1, mail: 2, photos: 0, bills: 3 };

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
  const isOpen = (name: Access) => allowed[name] && !off;
  const toggle = (name: Access) => setAllowed((now) => ({ ...now, [name]: !now[name] }));
  return (
    <section className="wide" id="agents">
      <h2>
        <Lines of={agents.title} />
      </h2>
      <p className="lead">{agents.lead}</p>
      <div className="agents">
        <Cabinet
          label={agents.rights(agents.names[agent]!)}
          disabled={off}
          doors={ACCESS.map((name) => ({ name, label: agents.access[name], open: isOpen(name) }))}
          onToggle={toggle}
        />
        <div className="chat">
          <div className="minds" role="radiogroup" aria-label={agents.label}>
            {agents.names.map((name, i) => (
              <label key={name} data-on={i === agent || undefined}>
                <input
                  type="radio"
                  name="agent"
                  checked={i === agent}
                  onChange={() => setAgent(i)}
                />
                <Icon name={AGENTS[i]!} />
                {name}
              </label>
            ))}
          </div>
          <ul className="talk" aria-live="polite">
            {agents.talk.map(({ ask, rules, missing }) => {
              const rule = rules.find(({ needs }) => isOpen(needs));
              const say = off ? agents.off : (rule?.say ?? missing);
              const needed = rules[0]!.needs;
              return (
                <li key={ask}>
                  <p className="me">{ask}</p>
                  <div className="it" key={say} data-known={rule ? true : undefined}>
                    <p>{say}</p>
                    {rule && (
                      <span className="from">
                        <Memory index={BEHIND[rule.needs]} lang={lang} />
                        {agents.from(agents.access[rule.needs])}
                      </span>
                    )}
                    {!rule && !off && (
                      <button type="button" onClick={() => toggle(needed)}>
                        <Icon name="key" />
                        {agents.unlock(agents.access[needed])}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="small">{agents.note}</p>
        </div>
      </div>
    </section>
  );
};
