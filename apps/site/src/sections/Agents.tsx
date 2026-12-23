import { Button, calm, Card, Icon, Segmented } from '@tupa/controls';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { ACCESS, type Access, type Lang, useCopy, useLang } from '../content';
import { drawMemory } from '../scene/atlas';
import { Cabinet } from './Cabinet';
import { Headline } from './Headline';
import { Words } from './Lines';
import { ChatGPT, Claude, Tupa } from './Logos';

const AGENTS = [
  { value: 'claude', logo: <Claude /> },
  { value: 'chatgpt', logo: <ChatGPT /> },
  { value: 'tupa', logo: <Tupa /> },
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
    void document.fonts.load('700 40px "Tupa Rounded"', lang === 'zh' ? '3川' : '3').then(paint);
    return () => {
      closed = true;
    };
  }, [index, lang]);
  return <canvas ref={canvas} aria-hidden="true" />;
};

/** The doors that open and shut by themselves, one at a time, and end as they began. */
const SHOW: Access[] = ['photos', 'bills', 'mail', 'mail', 'bills', 'photos'];
/** Long enough to see the door move and read the new answer, in milliseconds. */
const BEAT = 2400;

/** Shows what the doors do for as long as the section is on the screen and nobody has used it. */
const useShow = (section: RefObject<HTMLElement | null>, step: (name: Access) => void) => {
  const [playing, setPlaying] = useState(true);
  const run = useRef(step);
  run.current = step;
  useEffect(() => {
    if (!playing || calm()) return;
    const element = section.current!;
    let next = 0;
    let timer = 0;
    let resting = false;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        clearInterval(timer);
        if (!entry?.isIntersecting) return;
        timer = window.setInterval(() => {
          // The door under the pointer stays, so nobody clicks one that has just moved.
          if (resting || document.hidden) return;
          run.current(SHOW[next]!);
          next = (next + 1) % SHOW.length;
        }, BEAT);
      },
      { rootMargin: '-35% 0px' },
    );
    watcher.observe(element);
    const rest = ({ type, pointerType }: PointerEvent) => {
      resting = type === 'pointerenter' && pointerType === 'mouse';
    };
    const doors = element.querySelector<HTMLElement>('.cabinet')!;
    doors.addEventListener('pointerenter', rest);
    doors.addEventListener('pointerleave', rest);
    return () => {
      clearInterval(timer);
      watcher.disconnect();
      doors.removeEventListener('pointerenter', rest);
      doors.removeEventListener('pointerleave', rest);
    };
  }, [playing, section]);
  return { playing, stop: () => setPlaying(false) };
};

export const Agents = () => {
  const section = useRef<HTMLDivElement>(null);
  const { agents } = useCopy();
  const lang = useLang();
  const [agent, setAgent] = useState<Agent>('claude');
  const [allowed, setAllowed] = useState({ trips: true, mail: true, photos: false, bills: false });
  const [written, setWritten] = useState(false);
  const off = agent === 'none';
  // The doors are for assistants from outside. Inside Tupa everything of yours is at hand.
  const inside = agent === 'tupa';
  const isOpen = (name: Access) => (inside || allowed[name]) && !off;
  const turn = (name: Access) => setAllowed((now) => ({ ...now, [name]: !now[name] }));
  const { playing, stop } = useShow(section, turn);
  const source = (name: Access, shows = BEHIND[name]) => (
    <span className="from">
      <Memory index={shows} lang={lang} />
      {agents.from(agents.access[name])}
    </span>
  );
  const toggle = (name: Access) => {
    stop();
    turn(name);
  };
  return (
    <section className="wide" id="agents">
      <Headline of={agents.title} />
      <p className="t-lead">
        <Words of={agents.lead} />
      </p>
      <div
        className="agents"
        ref={section}
        onFocus={(e) => e.target.matches(':focus-visible') && stop()}
      >
        <Cabinet
          label={agents.rights()}
          disabled={off || inside}
          doors={ACCESS.map((name) => ({ name, label: agents.access[name], open: isOpen(name) }))}
          onToggle={toggle}
        />
        <Card className="chat">
          <Segmented<Agent>
            aria-label={agents.label}
            value={agent}
            onValueChange={(next) => {
              stop();
              setAgent(next);
            }}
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
          <ul className="talk" aria-live={playing ? 'off' : 'polite'}>
            {agents.talk.map(({ ask, rules, missing, write }) => {
              const rule = rules.find(({ needs }) => isOpen(needs));
              const done = rule && written ? write?.done : undefined;
              const say = off ? agents.off : (done ?? rule?.say ?? missing);
              const needed = rules[0]!.needs;
              const unlock = (
                <>
                  <Icon name="key" />
                  {agents.unlock(agents.access[needed])}
                </>
              );
              return (
                <li key={ask}>
                  <p className="me">{ask}</p>
                  <div className="answers">
                    {/* Every answer keeps its room, so the page never moves when one changes. */}
                    {rules.map(({ needs, say, shows }) => (
                      <div className="it" key={`room-${needs}`} data-known data-room aria-hidden>
                        <p>{say}</p>
                        {write ? (
                          <span className="t-button">{write.add}</span>
                        ) : (
                          source(needs, shows)
                        )}
                      </div>
                    ))}
                    <div className="it" data-room aria-hidden>
                      <p>{missing}</p>
                      <span className="t-button">{unlock}</span>
                    </div>
                    <div
                      className="it"
                      key={say}
                      data-known={rule ? true : undefined}
                      data-fades={rule || off ? undefined : true}
                    >
                      <p>{say}</p>
                      {rule && !write && source(rule.needs, rule.shows)}
                      {rule && write && (
                        <Button
                          variant={done ? 'default' : 'primary'}
                          onClick={() => {
                            stop();
                            setWritten(!written);
                          }}
                        >
                          {done ? write.undo : write.add}
                        </Button>
                      )}
                      {!rule && !off && <Button onClick={() => toggle(needed)}>{unlock}</Button>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="t-small">{inside ? agents.noteInside : agents.note}</p>
        </Card>
      </div>
    </section>
  );
};
