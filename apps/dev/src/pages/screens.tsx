import { Segmented, usePrefersDark } from '@tupa/controls';
import { useState } from 'react';
import { useCopy } from '../content';
import { fileOf, useRun, useRuns } from '../data';
import { newest } from '../report';
import { Page, Waiting } from './kit';

export const Screens = () => {
  const { screens: words, quality } = useCopy();
  const runs = useRuns();
  const last = runs ? newest(runs, ({ screens }) => screens > 0) : undefined;
  const run = useRun(last?.id);
  const dark = usePrefersDark();
  const [size, setSize] = useState<'phone' | 'MacBook Air'>('phone');
  const [chosen, setScheme] = useState<'light' | 'dark'>();
  // It starts with the colors of the page around it.
  const scheme = chosen ?? (dark ? 'dark' : 'light');
  const shown = run?.screens.filter((one) => one.size === size && one.scheme === scheme) ?? [];
  const apps = [...new Set(shown.map(({ app }) => app))];
  return (
    <Page title={words.title} lead={words.lead} tab={quality.screens} part="screens">
      <div className="choices">
        <Segmented
          aria-label={words.size}
          items={[
            { value: 'phone', label: words.phone },
            { value: 'MacBook Air', label: words.laptop },
          ]}
          value={size}
          onValueChange={setSize}
        />
        <Segmented
          aria-label={words.scheme}
          items={[
            { value: 'light', label: words.light },
            { value: 'dark', label: words.dark },
          ]}
          value={scheme}
          onValueChange={setScheme}
        />
      </div>
      {!run && <Waiting of={last ? run : runs} none={words.none} />}
      {apps.map((app) => (
        <section key={app} className="part">
          <h2 className="t-heading">{app[0]!.toUpperCase() + app.slice(1)}</h2>
          <ul className="gallery" data-size={size === 'phone' ? 'phone' : 'laptop'}>
            {shown
              .filter((one) => one.app === app)
              .map(({ name, picture }) => (
                <li key={picture}>
                  <a href={fileOf(run!.id, picture)} target="_blank" rel="noreferrer">
                    <img
                      src={fileOf(run!.id, picture)}
                      alt=""
                      loading="lazy"
                      width={size === 'phone' ? 390 : 1440}
                      height={size === 'phone' ? 844 : 789}
                    />
                    <span>{name}</span>
                  </a>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </Page>
  );
};
