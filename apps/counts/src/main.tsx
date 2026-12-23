import { Card, Headline, RollingNumber, Segmented, Stage } from '@tupa/controls';
import { type ReactNode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Row } from './store';
import { type Period, startOf, sumBy, total } from './sums';
import { nameOf, sourceOf, words } from './words';
import '@tupa/controls/styles.css';
import './style.css';

const PERIODS = ['day', 'week', 'month'] as const;
const SITES = ['tupa.one', 'demo.tupa.one'] as const;
const isVisit = ({ name }: Row) => name === 'visit';
/** How far they went. */
const MAIN = {
  demo: (name: string) => name === 'demo',
  install: (name: string) => name === 'install',
  copy: (name: string) => name.startsWith('copy:'),
  github: (name: string) => name === 'github',
};

type Answer = Row[] | 'closed' | 'failed';
const read = async (): Promise<Answer> => {
  // The private link brings the key behind the #, which no server writes down.
  const key = location.hash.slice(1);
  if (key) {
    history.replaceState(null, '', '/');
    await fetch('/open', { method: 'POST', body: key });
  }
  const answer = await fetch(`/data?since=${startOf('month')}`);
  if (answer.status === 401) return 'closed';
  return answer.ok ? ((await answer.json()) as Row[]) : 'failed';
};

const List = ({ title, of }: { title: string; of: [string, number][] }) => {
  const most = of[0]?.[1] ?? 1;
  return (
    <Card as="section">
      <h2>{title}</h2>
      {of.length ? (
        <ul>
          {of.map(([name, count]) => (
            <li key={name}>
              <span>{name}</span>
              <b>{count.toLocaleString()}</b>
              <i style={{ width: `${(count / most) * 100}%` }} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="t-small">{words.none}</p>
      )}
    </Card>
  );
};

const Numbers = ({ all }: { all: Row[] }) => {
  const [period, setPeriod] = useState<Period>('day');
  const [source, setSource] = useState('all');
  const since = startOf(period);
  const inPeriod = all.filter(({ hour }) => hour >= since);
  const visits = inPeriod.filter(isVisit);
  const chosen = inPeriod.filter((row) => source === 'all' || row.source === source);
  const rows = chosen.filter((row) => !isVisit(row));
  const onSite = rows.filter(({ site }) => site === 'tupa.one');
  const inDemo = rows.filter(({ site }) => site === 'demo.tupa.one');
  return (
    <>
      <div className="choices">
        <Segmented
          surface="bar"
          aria-label={words.period}
          items={PERIODS.map((value) => ({ value, label: words.periods[value] }))}
          value={period}
          onValueChange={setPeriod}
        />
        <Segmented
          surface="bar"
          aria-label={words.from}
          items={['all', 'x', 'v2ex'].map((value) => ({
            value,
            label: value === 'all' ? words.all : sourceOf(value),
          }))}
          value={source}
          onValueChange={setSource}
        />
      </div>
      <Card as="section">
        <h2>{period === 'day' ? words.visitors : words.visitorsByDay}</h2>
        <div className="visitors">
          {SITES.map((site) => {
            const here = visits.filter((row) => row.site === site);
            const [x, v2ex] = ['x', 'v2ex'].map((one) =>
              total(here.filter((row) => row.source === one)),
            ) as [number, number];
            return (
              <p key={site}>
                <strong>
                  <RollingNumber
                    value={total(chosen.filter((row) => isVisit(row) && row.site === site))}
                  />
                </strong>
                <span>{words.sites[site]}</span>
                <small>
                  X {x} · V2EX {v2ex} · {words.others} {total(here) - x - v2ex}
                </small>
              </p>
            );
          })}
        </div>
      </Card>
      <Card as="section" className="main">
        {(Object.keys(MAIN) as (keyof typeof MAIN)[]).map((name) => (
          <p key={name}>
            <strong>
              <RollingNumber value={total(rows.filter((row) => MAIN[name](row.name)))} />
            </strong>
            <span>{words.main[name]}</span>
          </p>
        ))}
      </Card>
      <div className="lists">
        <List title={words.site} of={sumBy(onSite, ({ name }) => nameOf(name))} />
        <List title={words.used} of={sumBy(inDemo, ({ name }) => nameOf(name))} />
        <List title={words.sources} of={sumBy(visits, (row) => sourceOf(row.source))} />
      </div>
      <p className="t-small">
        {words.note}{' '}
        <a href="https://dash.cloudflare.com/?to=/:account/web-analytics">{words.visits}</a>
      </p>
    </>
  );
};

const App = () => {
  const [answer, setAnswer] = useState<Answer>();
  useEffect(() => {
    const load = () =>
      read()
        .catch((): Answer => 'failed')
        .then(setAnswer);
    void load();
    // Whoever comes back to this tab wants the numbers of now.
    const onShow = () => void (document.visibilityState === 'visible' && load());
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  let content: ReactNode = null;
  if (answer === 'closed' || answer === 'failed')
    content = <p className="t-lead">{answer === 'closed' ? words.closedHint : words.failed}</p>;
  else if (answer) content = <Numbers all={answer} />;
  return (
    <Stage>
      <div className="page">
        <Headline as="h1" of={`*${answer === 'closed' ? words.closed : words.title}*`} />
        {content}
      </div>
    </Stage>
  );
};

document.title = `${words.title} · Tupa`;
createRoot(document.getElementById('root')!).render(<App />);
