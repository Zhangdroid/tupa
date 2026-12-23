import { percent, useCopy } from '../content';
import { useRun, useRuns } from '../data';
import { newest } from '../report';
import { Page, Waiting } from './kit';

const format = new Intl.NumberFormat('en');

export const Coverage = () => {
  const { coverage: words, quality } = useCopy();
  const runs = useRuns();
  const last = runs ? newest(runs, ({ lines }) => !!lines) : undefined;
  const run = useRun(last?.id);
  return (
    <Page title={words.title} lead={words.lead} tab={quality.coverage} part="coverage">
      {!run && <Waiting of={last ? run : runs} none={words.none} />}
      {run &&
        Object.entries(words.groups).map(([group, title]) => {
          const areas = run.coverage
            .filter(({ area }) => area.startsWith(`${group}/`))
            .toSorted((a, b) => b.covered / b.lines - a.covered / a.lines);
          const all = areas.reduce((sum, { lines }) => sum + lines, 0);
          const covered = areas.reduce((sum, one) => sum + one.covered, 0);
          return areas.length ? (
            <section key={group} className="part">
              <header className="named">
                <h2 className="t-heading">
                  {title}, {percent(covered, all)}
                </h2>
                <p>{words.lines(format.format(covered), format.format(all))}</p>
              </header>
              <ul className="bars">
                {areas.map((one) => (
                  <li
                    key={one.area}
                    title={words.lines(format.format(one.covered), format.format(one.lines))}
                  >
                    <b>{one.area.slice(group.length + 1)}</b>
                    <span className="bar" aria-hidden="true">
                      <i style={{ width: `${(one.covered / one.lines) * 100}%` }} />
                    </span>
                    <span className="t-num">{percent(one.covered, one.lines)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
    </Page>
  );
};
