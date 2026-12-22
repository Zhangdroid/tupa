import { Button, Card, Icon, Segmented } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { ACCESS, type Access, type Lang, useCopy, useLang } from '../content';
import { drawMemory } from '../scene/atlas';
import { Cabinet } from './Cabinet';
import { Lines } from './Lines';
import { ChatGPT, Claude } from './Logos';

const AGENTS = [
  { value: 'claude', logo: <Claude /> },
  { value: 'chatgpt', logo: <ChatGPT /> },
  { value: 'local', logo: <Icon name="chip" /> },
  { value: 'none', logo: <Icon name="night" /> },
] as const;
type Agent = (typeof AGENTS)[number]['value'];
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
  const [agent, setAgent] = useState<Agent>('claude');
  const [allowed, setAllowed] = useState({ trips: true, mail: true, photos: false, bills: false });
  const off = agent === 'none';
  const name = agents.names[AGENTS.findIndex(({ value }) => value === agent)]!;
  const isOpen = (name: Access) => allowed[name] && !off;
  const toggle = (name: Access) => setAllowed((now) => ({ ...now, [name]: !now[name] }));
  return (
    <section className="wide" id="agents">
      <h2 className="t-title">
        <Lines of={agents.title} />
      </h2>
      <p className="t-lead">{agents.lead}</p>
      <div className="agents">
        <Cabinet
          label={agents.rights(name)}
          disabled={off}
          doors={ACCESS.map((name) => ({ name, label: agents.access[name], open: isOpen(name) }))}
          onToggle={toggle}
        />
        <Card className="chat">
          <Segmented<Agent>
            aria-label={agents.label}
            value={agent}
            onValueChange={setAgent}
            items={AGENTS.map(({ value, logo }, i) => ({
              value,
              label: (
                <span className="agent">
                  {logo}
                  {agents.names[i]}
                </span>
              ),
            }))}
          />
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
                      <Button onClick={() => toggle(needed)}>
                        <Icon name="key" />
                        {agents.unlock(agents.access[needed])}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="t-small">{agents.note}</p>
        </Card>
      </div>
    </section>
  );
};
