import { repository } from '../built';
import { useCopy } from '../content';
import { usePlatform } from '../platform';
import { newest, type Platform, type Summary } from '../report';
import { fileOf, useRuns } from '../data';
import { Mark, Page, Platforms, Waiting } from './kit';

export const lastOf = (runs: Summary[], id: string, platform: Platform) => {
  const is = (flow: Summary['flows'][number]) => flow.id === id && flow.platform === platform;
  const run = newest(runs, ({ flows }) => flows.some(is));
  const flow = run?.flows.find(is);
  return run && flow ? { ...flow, cover: fileOf(run.id, flow.cover) } : undefined;
};

export const Features = () => {
  const { features: words, quality, platforms } = useCopy();
  const platform = usePlatform();
  const runs = useRuns();
  return (
    <Page title={words.title} lead={words.lead} tab={quality.features}>
      <div className="choices">
        <Platforms />
      </div>
      {!runs && <Waiting of={runs} />}
      {runs &&
        repository.features.map(({ app, features, platforms: has }) => {
          if (!has.includes(platform))
            return (
              <section key={app} className="part">
                <h2 className="t-heading">{app}</h2>
                <p className="none">{platforms.noApp(app, platform)}</p>
              </section>
            );
          const rows = features.map((feature) => ({
            ...feature,
            films: feature.flows.flatMap((id) => {
              const last = lastOf(runs, id, platform);
              return last ? [{ id, last }] : [];
            }),
          }));
          const open = rows.filter(({ films }) => !films.length);
          return (
            <section key={app} className="part">
              <header className="named">
                <h2 className="t-heading">{app}</h2>
                <p>{words.count(features.length - open.length, features.length)}</p>
              </header>
              <ul className="board films">
                {rows.flatMap(({ name, films }) =>
                  films.map(({ id, last }) => (
                    <li key={name + id}>
                      <a href={`/features/${id}`}>
                        <span className="cover">
                          <img src={last.cover} alt="" loading="lazy" width="292" height="633" />
                        </span>
                        <b>{name}</b>
                        <Mark is={last.passed ? 'passed' : 'failed'} />
                      </a>
                    </li>
                  )),
                )}
              </ul>
              {open.length > 0 && (
                <div className="open">
                  <h3>{platforms.untested(platform)}</h3>
                  <ul>
                    {open.map(({ name }) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          );
        })}
    </Page>
  );
};
