import { Button, Ground, Headline, Icon, Segmented, usePrefersDark, Words } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useRouter } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import type { Change } from '../api';
import { api, repository } from '../built';
import type { Example } from '../live/record';
import { useCopy } from '../content';
import { iconOfPart } from '../icons';
import { useRuns } from '../data';
import { isAbout, newest } from '../report';
import { ChangeList } from './changes';
import { Console } from './console';
import { Page } from './kit';
import { FilmRow, State } from './quality';
import { hrefOf, useNameOf } from './reference';
import { Ways } from './start';

export const TASKS = {
  save: ['records', 'POST /v1/records'],
  ask: ['memory', 'POST /v1/memory/search'],
  sync: ['sync', 'GET /v1/sync'],
} as const;
type Task = keyof typeof TASKS;

/** The guides that explain the whole. */
const START = [
  'build/repository',
  'data/protocol',
  'sync/offline',
  'access/app-grants',
  'build/new-app',
];

const requests = api.groups.reduce((sum, group) => sum + group.requests.length, 0);

/** One place to send a request, with what it answers beside it. */
const Try = ({ examples }: { examples: Example[] }) => {
  const { home } = useCopy();
  const [task, setTask] = useState<Task>('save');
  const example = examples[Object.keys(TASKS).indexOf(task)]!;
  return (
    <section className="wide part try">
      <div>
        <Headline of={home.try} />
        <p className="t-lead">{home.console}</p>
        <Segmented
          aria-label={home.try.replaceAll('*', '')}
          surface="bar"
          value={task}
          onValueChange={setTask}
          items={(Object.keys(TASKS) as Task[]).map((value) => ({
            value,
            label: home.tasks[value],
          }))}
        />
      </div>
      <Console example={example} />
    </section>
  );
};

const counts = api.groups.map((group) => group.requests.length);

/** The whole API as a wall. Each part is an opening, and each of its requests is one light. */
const Parts = () => {
  const { home } = useCopy();
  const nameOf = useNameOf();
  const dark = usePrefersDark();
  const [near, setNear] = useState(0);
  const lamps = useMemo(() => counts.map((_, at) => (at === near ? 1 : 0)), [near]);
  return (
    <Wall className="wall" dark={dark} lamps={lamps} things={counts}>
      <nav className="t-arches" aria-label={home.wall}>
        {api.groups.map((group, at) => (
          <a
            key={group.slug}
            href={hrefOf(group)}
            data-first={at === near ? '' : undefined}
            onPointerEnter={({ pointerType }) => pointerType === 'mouse' && setNear(at)}
            onFocus={() => setNear(at)}
          >
            <span className="t-opening" data-opening>
              <Icon name={iconOfPart(group.slug)} />
            </span>
            <span className="t-band" data-band>
              {nameOf(group)}
            </span>
          </a>
        ))}
      </nav>
    </Wall>
  );
};

export const Home = ({ latest, examples }: { latest: Change[]; examples: Example[] }) => {
  const { history } = useRouter();
  const { home, quality } = useCopy();
  const runs = useRuns();
  const last = runs ? newest(runs, (one) => isAbout(one) && one.checks.passed > 0) : undefined;
  const guides = repository.guides.flatMap((group) => group.guides);
  const ways = {
    app: '/guides/build/new-app',
    script: '/start',
    assistant: '/tools',
    server: '/guides/build/extensions',
  };
  return (
    <>
      <div className="wide hero">
        <Page title={home.title} lead={home.lead} lit>
          <p className="actions">
            <Button variant="primary" onClick={() => history.push('/start')}>
              {home.start}
            </Button>
            <a href="/api">{home.read}</a>
          </p>
          <dl className="facts">
            {[
              [requests, home.facts.requests, '/api'],
              [api.types.length, home.facts.types, '/types'],
              [api.tools.length, home.facts.tools, '/tools'],
            ].map(([count, name, href]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <a href={String(href)}>{count}</a>
                </dd>
              </div>
            ))}
          </dl>
        </Page>
        <Parts />
        <Ground />
      </div>
      <Try examples={examples} />
      <section className="wide part">
        <Headline of={home.ways} />
        <Ways
          of={(Object.keys(ways) as (keyof typeof ways)[]).map((way) => ({
            href: ways[way],
            title: home.way[way]![0]!,
            text: home.way[way]![1]!,
          }))}
        />
      </section>
      <section className="wide part">
        <Headline of={home.built} />
        <p className="t-lead">
          <Words of={home.builtLead} />
        </p>
        <img className="drawn" src="/architecture.svg" alt={home.architecture} />
        <h3 className="t-heading">{home.guides}</h3>
        <ul className="board">
          {START.flatMap((slug) => guides.find((guide) => guide.slug === slug) ?? []).map(
            ({ slug, title }) => (
              <li key={slug}>
                <a href={`/guides/${slug}`}>
                  <b>{title}</b>
                </a>
              </li>
            ),
          )}
        </ul>
      </section>
      {last && (
        <section className="wide part">
          <Headline of={home.proof} />
          <p className="t-lead">
            <Words of={home.proofLead} />
          </p>
          <State run={last} />
          <FilmRow runs={runs!} />
          <p>
            <a href="/features">{quality.watch}</a>
          </p>
        </section>
      )}
      <section className="wide part">
        <Headline of={home.changes} />
        <ChangeList of={latest.slice(0, 6)} />
        <p>
          <a href="/changes">{home.allChanges}</a>
        </p>
      </section>
    </>
  );
};
