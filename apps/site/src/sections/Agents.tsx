import { useState } from 'react';
import { ACCESS, useCopy } from '../content';
import { Radios } from './Radios';

export const Agents = () => {
  const { agents } = useCopy();
  const [agent, setAgent] = useState(0);
  const [allowed, setAllowed] = useState({ trips: true, mail: true, photos: false, bills: false });
  const off = agent === agents.names.length - 1;
  return (
    <section className="agents" id="agents">
      <div className="wide">
        <h2>{agents.title}</h2>
        <p className="lead">{agents.lead}</p>
        <div className="demo">
          <div className="keys">
            <Radios
              className="who"
              label={agents.label}
              options={agents.names.map((name) => ({ name }))}
              value={agent}
              onChange={setAgent}
            />
            <div
              className="rights"
              role="group"
              aria-label={agents.rights(agents.names[agent]!)}
              data-off={off || undefined}
            >
              {ACCESS.map((name) => (
                <button
                  key={name}
                  role="switch"
                  aria-checked={allowed[name] && !off}
                  disabled={off}
                  onClick={() => setAllowed((now) => ({ ...now, [name]: !now[name] }))}
                >
                  <span>{agents.access[name]}</span>
                  <i />
                </button>
              ))}
            </div>
            <p>{agents.note}</p>
          </div>
          <div className="talk" aria-live="polite">
            {agents.talk.map(({ ask, rules, missing }) => {
              const rule = off ? undefined : rules.find((r) => allowed[r.needs]);
              const say = off ? agents.off : (rule?.say ?? missing);
              return (
                <div key={ask}>
                  <p className="me">{ask}</p>
                  <p className="it" key={say} data-known={rule ? true : undefined}>
                    {say}
                    {rule && <span>{agents.from(agents.access[rule.needs])}</span>}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
