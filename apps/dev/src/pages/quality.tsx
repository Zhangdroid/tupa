import { Ground, Headline, Words } from '@tupa/controls';
import { repository } from '../built';
import { ago, CHECKS, percent, useCopy, useLang } from '../content';
import { fileOf, useRun, useRuns } from '../data';
import { keepPlatform } from '../platform';
import {
  isAbout,
  newest,
  picturesOf,
  type Platform,
  PLATFORMS,
  type Run,
  type Summary,
} from '../report';
import { lastOf } from './features';
import { Checks, Mark, markOf, Page, Waiting } from './kit';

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

/** Films that stand on the ground like phones. */
export const FilmRow = ({ runs }: { runs: Summary[] }) => {
  const films = SHOWN.flatMap((id) => {
    const is = (flow: Summary['flows'][number]) =>
      flow.id === id && flow.platform === 'Web' && flow.passed;
    const run = newest(runs, ({ flows }) => flows.some(is));
    const flow = run?.flows.find(is);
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
export const State = ({ run }: { run: Summary }) => {
  const lang = useLang();
  const { quality, runs } = useCopy();
  const mark = markOf(run);
  return (
    <a className="state" href={`/runs/${run.id}`}>
      <Mark is={mark} />
      <b>{mark === 'passed' ? quality.good : quality.bad}</b>
      <span>
        {ago(lang, run.at)}, {run.where === 'github' ? runs.onGithub : runs.onComputer}
      </span>
    </a>
  );
};

/** What is known about one platform, and what is not. */
const Result = ({
  runs,
  whole,
  platform,
}: {
  runs: Summary[];
  whole: Run | null | undefined;
  platform: Platform;
}) => {
  const { platforms: words } = useCopy();
  // A platform may have runs of its own, because its simulators take long.
  const own = useRun(
    newest(runs, (one) => isAbout(one, platform) && one.checks.passed + one.checks.failed > 0)?.id,
  );
  const checks = [
    ...(own?.checks.filter(({ name }) => CHECKS[name]?.on === platform) ?? []),
    ...(whole?.checks.filter(({ name }) => CHECKS[name]?.on === platform) ?? []),
  ].filter(({ result }) => result !== 'skipped');
  const passed = checks.filter(({ result }) => result === 'passed').length;
  const features = repository.features
    .filter(({ platforms }) => platforms.includes(platform))
    .flatMap(({ features }) => features);
  const films = features.map(({ flows }) =>
    flows.flatMap((id) => lastOf(runs, id, platform) ?? []),
  );
  const filmed = films.filter(({ length }) => length).length;
  const played = films.flat().every(({ passed }) => passed);
  const shown = newest(runs, (one) => picturesOf(one, platform) > 0);
  const lines: [string, 'passed' | 'failed' | 'skipped', string?][] = [
    filmed
      ? [words.films(filmed, features.length), played ? 'passed' : 'failed', '/features']
      : [words.noFilms, 'skipped', '/features'],
    shown
      ? [words.pictures(picturesOf(shown, platform)), 'passed', '/screens']
      : [words.noPictures, 'skipped', '/screens'],
    checks.length
      ? [words.checks(passed, checks.length), passed === checks.length ? 'passed' : 'failed']
      : [words.noChecks, 'skipped'],
  ];
  return (
    <li>
      <h3>{platform}</h3>
      <ul>
        {lines.map(([text, is, href]) => (
          <li key={text}>
            <Mark is={is} />
            {href ? (
              <a href={href} onClick={() => keepPlatform(platform)}>
                {text}
              </a>
            ) : (
              text
            )}
          </li>
        ))}
      </ul>
    </li>
  );
};

export const Quality = () => {
  const lang = useLang();
  const { quality, platforms: words, none } = useCopy();
  const runs = useRuns();
  const last = runs ? newest(runs, (one) => isAbout(one) && one.checks.passed > 0) : undefined;
  const counted = runs ? newest(runs, ({ lines }) => !!lines) : undefined;
  const whole = useRun(last?.id);
  return (
    <>
      <Page title={quality.title} lead={quality.lead} tab={quality.parts} lit>
        {last ? <State run={last} /> : !runs?.length && <Waiting of={runs} none={none} />}
        {runs && <FilmRow runs={runs} />}
        {last && (
          <dl className="facts">
            {counted?.lines && (
              <div>
                <dt>{quality.facts.lines}</dt>
                <dd>
                  <a href="/coverage">{percent(counted.lines.covered, counted.lines.total)}</a>
                </dd>
              </div>
            )}
            <div>
              <dt>{quality.facts.checks}</dt>
              <dd>
                <a href={`/runs/${last.id}`}>
                  {last.checks.passed}/{last.checks.passed + last.checks.failed}
                </a>
              </dd>
            </div>
          </dl>
        )}
      </Page>
      {runs && (
        <section className="wide part">
          <Headline of={words.title} />
          <p className="t-lead">
            <Words of={words.lead} />
          </p>
          <ul className="platforms">
            {PLATFORMS.map((platform) => (
              <Result key={platform} runs={runs} whole={whole} platform={platform} />
            ))}
          </ul>
        </section>
      )}
      {whole && (
        <section className="wide part">
          <Headline of={quality.how} />
          <p className="t-lead">
            <Words of={quality.howLead} />
          </p>
          <Checks checks={whole.checks} whole />
        </section>
      )}
    </>
  );
};
