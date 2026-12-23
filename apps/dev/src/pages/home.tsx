import { Ground, Headline, Words } from '@tupa/controls';
import { repository } from '../built';
import { ago, CHECKS, lasted, percent, useCopy, useLang } from '../content';
import { fileOf, useRun, useRuns } from '../data';
import { newest, type Summary } from '../report';
import { Mark, markOf, Page, Waiting } from './kit';

/** Those that say most about Tupa. The first ones that have a film stand on the ground. */
const SHOWN = [
  'trip/new-trip',
  'trip/settle-up',
  'trip/say-it',
  'home/connect-an-assistant',
  'trip/invite',
  'trip/offline',
  'home/set-up-a-server',
];

/** The guides that explain the whole. */
const START = [
  'build/repository',
  'data/protocol',
  'sync/offline',
  'access/app-grants',
  'build/new-app',
];

const Row = ({ runs }: { runs: Summary[] }) => {
  const films = SHOWN.flatMap((id) => {
    const run = newest(runs, ({ flows }) => flows.some((flow) => flow.id === id && flow.passed));
    const flow = run?.flows.find((one) => one.id === id);
    return run && flow ? [{ id, cover: fileOf(run.id, flow.cover) }] : [];
  }).slice(0, 5);
  if (!films.length) return null;
  return (
    <div className="standing">
      <ul>
        {films.map(({ id, cover }) => (
          <li key={id}>
            <a href={`/features/${id}`}>
              <img src={cover} alt={repository.flows[id]?.name ?? id} width="292" height="633" />
            </a>
          </li>
        ))}
      </ul>
      <Ground light="50%" />
    </div>
  );
};

/** Says in one sentence how the published code is doing. */
const State = ({ run }: { run: Summary }) => {
  const lang = useLang();
  const { home, runs } = useCopy();
  const mark = markOf(run);
  return (
    <a className="state" href={`/runs/${run.id}`}>
      <Mark is={mark} />
      <b>{mark === 'passed' ? home.good : home.bad}</b>
      <span>
        {ago(lang, run.at)}, {run.where === 'github' ? runs.onGithub : runs.onComputer}
      </span>
    </a>
  );
};

export const Home = () => {
  const lang = useLang();
  const { home, features: words, none, run: runWords } = useCopy();
  const runs = useRuns();
  const last = runs ? newest(runs, ({ checks }) => checks.passed > 0) : undefined;
  const counted = runs ? newest(runs, ({ lines }) => !!lines) : undefined;
  const whole = useRun(last?.id);
  const all = repository.features.flatMap(({ features }) => features);
  const filmed = all.filter(({ flows }) =>
    flows.some((id) => runs?.some((run) => run.flows.some((flow) => flow.id === id))),
  ).length;
  const guides = repository.guides.flatMap((group) => group.guides);
  return (
    <>
      <Page title={home.title} lead={home.lead} lit>
        {last ? <State run={last} /> : !runs?.length && <Waiting of={runs} none={none} />}
        {runs && <Row runs={runs} />}
        {last && (
          <dl className="facts">
            <div>
              <dt>{home.facts.films}</dt>
              <dd>
                <a href="/features">
                  {filmed}/{all.length}
                </a>
              </dd>
            </div>
            {counted?.lines && (
              <div>
                <dt>{home.facts.lines}</dt>
                <dd>
                  <a href="/coverage">{percent(counted.lines.covered, counted.lines.total)}</a>
                </dd>
              </div>
            )}
            <div>
              <dt>{home.facts.checks}</dt>
              <dd>
                <a href={`/runs/${last.id}`}>
                  {last.checks.passed}/{last.checks.passed + last.checks.failed}
                </a>
              </dd>
            </div>
          </dl>
        )}
      </Page>
      {whole && (
        <section className="wide part">
          <Headline of={home.how} />
          <p className="t-lead">{home.howLead}</p>
          <ul className="board checks">
            {whole.checks.map(({ name, result, seconds }) => (
              <li key={name}>
                <Mark is={result} />
                <b>{name}</b>
                <span>{CHECKS[name]?.[lang]}</span>
                <small>{seconds === undefined ? runWords.skipped : lasted(lang, seconds)}</small>
              </li>
            ))}
          </ul>
          <p>
            <a href="/features">{home.watch}</a>
            {words.count(filmed, all.length) && <> · {words.count(filmed, all.length)}</>}
          </p>
        </section>
      )}
      <section className="wide part">
        <Headline of={home.built} />
        <p className="t-lead">
          <Words of={home.builtLead} />
        </p>
        <img className="drawn" src="/architecture.svg" alt={home.architecture} />
        <h3 className="t-heading">{home.start}</h3>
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
    </>
  );
};
