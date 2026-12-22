import { Card, Segmented, SwitchRow } from '@tupa/controls';
import { useState } from 'react';
import { ACCESS, useCopy } from '../content';

export const Agents = () => {
  const { agents } = useCopy();
  const [chosen, setChosen] = useState('0');
  const [allowed, setAllowed] = useState({ trips: true, mail: true, photos: false, bills: false });
  const agent = Number(chosen);
  const off = agent === agents.names.length - 1;
  return (
    <section className="wide" id="agents">
      <h2>{agents.title}</h2>
      <p className="lead">{agents.lead}</p>
      <Card className="agents">
        <div className="keys">
          <Segmented
            aria-label={agents.label}
            items={agents.names.map((label, i) => ({ value: String(i), label }))}
            value={chosen}
            onValueChange={setChosen}
          />
          <div
            className="rights"
            role="group"
            aria-label={agents.rights(agents.names[agent]!)}
            data-off={off || undefined}
          >
            {ACCESS.map((name) => (
              <SwitchRow
                key={name}
                checked={allowed[name] && !off}
                disabled={off}
                onCheckedChange={(on) => setAllowed((now) => ({ ...now, [name]: on }))}
              >
                {agents.access[name]}
              </SwitchRow>
            ))}
          </div>
          <p className="small">{agents.note}</p>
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
      </Card>
    </section>
  );
};
