import { Button, Headline, Segmented, Words } from '@tupa/controls';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import type { Change } from '../api';
import { api, repository } from '../built';
import type { Example } from '../live/record';
import { useCopy } from '../content';
import { useRuns } from '../data';
import { newest } from '../report';
import { ChangeList } from './changes';
import { Console } from './console';
import { Page } from './kit';
import { FilmRow, State } from './quality';
import { hrefOf } from './reference';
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

/** The first thing to do here is to send a request. */
const Try = ({ examples }: { examples: Example[] }) => {
  const { home } = useCopy();
  const [task, setTask] = useState<Task>('save');
  const example = examples[Object.keys(TASKS).indexOf(task)]!;
  return (
    <div className="try">
      <Segmented
        aria-label={home.console}
        surface="bar"
        value={task}
        onValueChange={setTask}
        items={(Object.keys(TASKS) as Task[]).map((value) => ({ value, label: home.tasks[value] }))}
      />
      <Console key={task} example={example} />
      <p>{home.console}</p>
    </div>
  );
};

export const Home = ({ latest, examples }: { latest: Change[]; examples: Example[] }) => {
  const { history } = useRouter();
  const { home, quality } = useCopy();
  const runs = useRuns();
  const last = runs ? newest(runs, ({ checks }) => checks.passed > 0) : undefined;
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
        <Try examples={examples} />
      </div>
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
        <Headline of={home.api} />
        <ul className="board columns">
          {api.groups.map((group) => (
            <li key={group.slug}>
              <a href={hrefOf(group)}>
                <b>{group.name}</b>
                <small>{group.requests.length}</small>
              </a>
            </li>
          ))}
        </ul>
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
