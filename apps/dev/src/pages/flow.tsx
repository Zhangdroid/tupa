import { Segmented } from '@tupa/controls';
import { repository } from '../built';
import { useRef, useState } from 'react';
import { ago, useCopy, useLang } from '../content';
import { fileOf, useRun, useRuns } from '../data';
import { newest, type Summary } from '../report';
import { Code } from './code';
import { Mark, Page, SOURCE, Waiting } from './kit';

const has = (id: string, platform: string) => (run: Summary) =>
  run.flows.some((flow) => flow.id === id && flow.platform === platform);

/** The film, with its steps beside it. A touch on a step goes to that moment. */
const Film = ({ runId, id, platform }: { runId: string; id: string; platform: string }) => {
  const { flow: words } = useCopy();
  const film = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(0);
  const run = useRun(runId);
  const flow = run?.flows.find((one) => one.id === id && one.platform === platform);
  if (!flow) return <Waiting of={run} />;
  const open = flow.steps.findLastIndex(({ at }) => at <= now + 0.05);
  return (
    <div className="film">
      {/* The steps say in words what happens, and nobody speaks in it. */}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={film}
        src={fileOf(runId, flow.film)}
        poster={fileOf(runId, flow.cover)}
        width="584"
        height="1266"
        controls
        muted
        playsInline
        autoPlay={!matchMedia('(prefers-reduced-motion: reduce)').matches}
        onTimeUpdate={({ currentTarget }) => setNow(currentTarget.currentTime)}
      />
      <div>
        <h2 className="t-heading">{words.steps}</h2>
        {!flow.passed && <p>{words.failed}</p>}
        <ol className="steps">
          {flow.steps.map(({ label, at, error }, i) => (
            <li key={at}>
              <button
                type="button"
                aria-current={i === open ? 'step' : undefined}
                onClick={() => {
                  film.current!.currentTime = at;
                  setNow(at);
                  void film.current!.play();
                }}
              >
                <i className="t-num">{i + 1}</i>
                <span>
                  {label}
                  {error && <small>{error}</small>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
};

export const Flow = ({ id }: { id: string }) => {
  const lang = useLang();
  const { flow: words, quality } = useCopy();
  const runs = useRuns();
  const source = repository.flows[id];
  const title = source?.name ?? id;
  const platforms = [
    ...new Set(
      runs?.flatMap(({ flows }) =>
        flows.filter((flow) => flow.id === id).map(({ platform }) => platform),
      ),
    ),
  ].toSorted((a, b) => Number(b === 'Web') - Number(a === 'Web'));
  const [chosen, setChosen] = useState<string>();
  const platform = chosen ?? platforms[0] ?? 'Web';
  const run = runs ? newest(runs, has(id, platform)) : undefined;
  const earlier = (runs ?? []).filter((one) => one.id !== run?.id && has(id, platform)(one));
  return (
    <Page title={`*${title}*`} tab={title}>
      <p className="over">
        <a href="/features">{quality.features}</a>
        {run && <span>{words.filmed(ago(lang, run.at))}</span>}
      </p>
      {platforms.length > 1 && (
        <Segmented
          aria-label={words.phone}
          items={platforms.map((value) => ({ value, label: value }))}
          value={platform}
          onValueChange={setChosen}
        />
      )}
      {run ? (
        <Film key={run.id + platform} runId={run.id} id={id} platform={platform} />
      ) : (
        <Waiting of={runs} none={words.noFilm} />
      )}
      {source && (
        <section className="part">
          <h2 className="t-heading">{words.play}</h2>
          <Code language="sh" code={`pnpm check:flows ${id}`} />
          <p>
            <a href={`${SOURCE}/blob/main/${source.path}`}>{words.source}</a>
            {source.needsServer && <>. {words.server}</>}
          </p>
        </section>
      )}
      {earlier.length > 0 && (
        <section className="part">
          <h2 className="t-heading">{words.before}</h2>
          <ul className="earlier">
            {earlier.slice(0, 12).map((one) => (
              <li key={one.id}>
                <a href={`/runs/${one.id}`}>
                  <Mark
                    is={
                      one.flows.find((flow) => flow.id === id && flow.platform === platform)!.passed
                        ? 'passed'
                        : 'failed'
                    }
                  />
                  {ago(lang, one.at)}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
};
