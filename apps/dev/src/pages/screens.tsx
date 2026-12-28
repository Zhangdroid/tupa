import { Segmented, usePrefersDark } from '@tupa/controls';
import { useState } from 'react';
import { useCopy } from '../content';
import { useRun, useRuns } from '../data';
import { usePlatform } from '../platform';
import { newest, picturesOf } from '../report';
import { Gallery, Page, Platforms, Waiting } from './kit';

export const Screens = () => {
  const { screens: words, quality } = useCopy();
  const runs = useRuns();
  const platform = usePlatform();
  const last = runs ? newest(runs, (one) => picturesOf(one, platform) > 0) : undefined;
  const run = useRun(last?.id);
  const dark = usePrefersDark();
  const [wanted, setSize] = useState<'phone' | 'MacBook Air'>('phone');
  // The other apps are on phones.
  const size = platform === 'Web' ? wanted : 'phone';
  const [chosen, setScheme] = useState<'light' | 'dark'>();
  // It starts with the colors of the page around it.
  const scheme = chosen ?? (dark ? 'dark' : 'light');
  const shown =
    run?.screens.filter(
      (one) => (one.platform ?? 'Web') === platform && one.size === size && one.scheme === scheme,
    ) ?? [];
  const apps = [...new Set(shown.map(({ app }) => app))];
  return (
    <Page title={words.title} lead={words.lead(platform)} tab={quality.screens}>
      <div className="choices">
        <Platforms />
        {last && platform === 'Web' && (
          <Segmented
            aria-label={words.size}
            items={[
              { value: 'phone', label: words.phone },
              { value: 'MacBook Air', label: words.laptop },
            ]}
            value={size}
            onValueChange={setSize}
          />
        )}
        {last && (
          <Segmented
            aria-label={words.scheme}
            items={[
              { value: 'light', label: words.light },
              { value: 'dark', label: words.dark },
            ]}
            value={scheme}
            onValueChange={setScheme}
          />
        )}
      </div>
      {!run && <Waiting of={last ? run : runs} none={words.none(platform)} />}
      {apps.map((app) => (
        <section key={app} className="part">
          <h2 className="t-heading">{app[0]!.toUpperCase() + app.slice(1)}</h2>
          <Gallery screens={shown.filter((one) => one.app === app)} run={run!.id} />
        </section>
      ))}
    </Page>
  );
};
