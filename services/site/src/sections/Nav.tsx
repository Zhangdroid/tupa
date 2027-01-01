import { Dock } from '@tupa/controls';
import { Berth, Logo } from '@tupa/controls/site';
import type { MouseEvent } from 'react';
import { homeHref, logoHref, pageHref, SOURCE } from '../address';
import { useCopy } from '../content';
import { GitHub } from './Logos';

/**
 * The places of the whole website, on every page the same. Each one is a page of its own, and the
 * logo leads home. These four are enough: a new app goes into the list behind Apps, a policy or a way
 * to get help into the footer. See "The navigation" in README.md.
 */
export const PLACES = ['apps', 'install', 'docs', 'github'] as const;
export type Place = (typeof PLACES)[number];

const HREF = {
  apps: () => pageHref('apps'),
  install: () => pageHref('install'),
  docs: () => pageHref('docs'),
  github: () => SOURCE,
} satisfies Record<Place, () => string>;

/** `onHome` goes to the top of the home page, if that is where it is. */
export const Nav = ({ value, onHome }: { value?: Place | undefined; onHome?: () => void }) => {
  const { nav, hero } = useCopy();
  const labels = {
    apps: nav.apps,
    install: nav.install,
    docs: nav.docs,
    github: (
      <span className="mark-only" role="img" aria-label="GitHub">
        <GitHub />
      </span>
    ),
  };
  const onLogo = (event: MouseEvent) => {
    if (!onHome || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onHome();
  };
  return (
    <>
      <Dock
        nativeLabels
        pages={PLACES.map((place) => ({
          value: place,
          label: labels[place],
          href: HREF[place](),
        }))}
        value={value}
        brand={<Berth />}
        onValueChange={(place) => location.assign(HREF[place]())}
        labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
      />
      <Logo href={homeHref()} src={logoHref()} onClick={onLogo} />
    </>
  );
};
