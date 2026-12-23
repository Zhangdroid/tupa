import { repository } from '../built';
import { useCopy } from '../content';
import { fileOf, useRuns } from '../data';
import { newest, type Summary } from '../report';
import { Mark, Page, Waiting } from './kit';

const lastOf = (runs: Summary[], id: string) => {
  const run = newest(runs, ({ flows }) => flows.some((flow) => flow.id === id));
  const flow = run?.flows.find((one) => one.id === id);
  return run && flow ? { ...flow, cover: fileOf(run.id, flow.cover) } : undefined;
};

export const Features = () => {
  const { features: words, quality } = useCopy();
  const runs = useRuns();
  return (
    <Page title={words.title} lead={words.lead} tab={quality.features} part="features">
      {!runs && <Waiting of={runs} />}
      {runs &&
        repository.features.map(({ app, features }) => {
          const rows = features.map((feature) => ({
            ...feature,
            flows: feature.flows.map((id) => ({ id, last: lastOf(runs, id) })),
          }));
          const filmed = rows.filter(({ flows }) => flows.some(({ last }) => last)).length;
          return (
            <section key={app} className="part">
              <header className="named">
                <h2 className="t-heading">{app}</h2>
                <p>{words.count(filmed, features.length)}</p>
              </header>
              <ul className="board films">
                {rows.map(({ name, flows }) =>
                  flows.length ? (
                    flows.map(({ id, last }) => (
                      <li key={name + id}>
                        <a href={`/features/${id}`}>
                          <span className="cover">
                            {last && (
                              <img
                                src={last.cover}
                                alt=""
                                loading="lazy"
                                width="292"
                                height="633"
                              />
                            )}
                          </span>
                          <b>{name}</b>
                          {last ? (
                            <Mark is={last.passed ? 'passed' : 'failed'} />
                          ) : (
                            <small>{words.without}</small>
                          )}
                        </a>
                      </li>
                    ))
                  ) : (
                    <li key={name} data-open>
                      <span className="cover" />
                      <b>{name}</b>
                      <small>{words.open}</small>
                    </li>
                  ),
                )}
              </ul>
            </section>
          );
        })}
    </Page>
  );
};
