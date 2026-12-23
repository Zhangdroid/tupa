import { repository } from '../built';
import { ago, CHECKS, lasted, useCopy, useLang } from '../content';
import { fileOf, useRun, useRuns } from '../data';
import { Mark, markOf, Page, SOURCE, Waiting } from './kit';

export const Runs = () => {
  const lang = useLang();
  const { runs: words, none, quality } = useCopy();
  const runs = useRuns();
  return (
    <Page title={words.title} lead={words.lead} tab={quality.runs} part="runs">
      {runs?.length ? (
        <ul className="board runs">
          {runs.map((run) => (
            <li key={run.id}>
              <a href={`/runs/${run.id}`}>
                <Mark is={markOf(run)} />
                <time dateTime={run.at}>{ago(lang, run.at)}</time>
                <b>{run.subject}</b>
                <small>
                  {[
                    words[run.where],
                    !run.main && words.unfinished,
                    run.flows.length > 0 && words.films(run.flows.length),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </small>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <Waiting of={runs} none={none} />
      )}
    </Page>
  );
};

export const RunPage = ({ id }: { id: string }) => {
  const lang = useLang();
  const { run: words, runs: list, quality } = useCopy();
  const run = useRun(id);
  if (!run)
    return (
      <Page title={list.title}>
        <Waiting of={run} />
      </Page>
    );
  return (
    <Page title={`*${run.subject}*`} tab={run.subject}>
      <p className="over">
        <a href="/runs">{quality.runs}</a>
        <time dateTime={run.at}>{ago(lang, run.at)}</time>
      </p>
      <dl className="about">
        <div>
          <dt>{words.commit}</dt>
          <dd>
            {run.clean ? (
              <a href={`${SOURCE}/commit/${run.commit}`}>{run.commit.slice(0, 7)}</a>
            ) : (
              run.commit.slice(0, 7)
            )}
            {!run.main && `, ${list.unfinished}`}
          </dd>
        </div>
        <div>
          <dt>{words.where}</dt>
          <dd>{list[run.where]}</dd>
        </div>
        <div>
          <dt>{words.took}</dt>
          <dd>{lasted(lang, run.seconds)}</dd>
        </div>
      </dl>
      {run.url && (
        <p>
          <a href={run.url}>{words.log}</a>
        </p>
      )}
      {run.checks.length > 0 && (
        <section className="part">
          <h2 className="t-heading">{words.checks}</h2>
          <ul className="board checks">
            {run.checks.map(({ name, result, seconds, reason }) => (
              <li key={name}>
                <Mark is={result} />
                <b>{name}</b>
                <span>{reason ?? CHECKS[name]?.[lang]}</span>
                <small>{seconds === undefined ? words.skipped : lasted(lang, seconds)}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {run.flows.length > 0 && (
        <section className="part">
          <h2 className="t-heading">{words.films}</h2>
          <ul className="gallery" data-size="phone">
            {run.flows.map((flow) => (
              <li key={flow.film}>
                <a href={fileOf(run.id, flow.film)} target="_blank" rel="noreferrer">
                  <img
                    src={fileOf(run.id, flow.cover)}
                    alt=""
                    loading="lazy"
                    width="390"
                    height="844"
                  />
                  <span>
                    <Mark is={flow.passed ? 'passed' : 'failed'} />
                    {repository.flows[flow.id]?.name ?? flow.name}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
};
