import { Dock } from '@tupa/controls';
import type { MouseEvent } from 'react';
import { homeHref, logoHref, pageHref, SOURCE } from '../address';
import { useCopy } from '../content';
import { GitHub } from './Logos';

/**
 * The places of the whole website, on every page the same. These five are enough: a new app goes
 * into the list behind Apps, a policy or a way to get help into the footer. See "The navigation" in README.md.
 */
const PLACES = ['product', 'apps', 'start', 'docs', 'github'] as const;
export type Place = (typeof PLACES)[number];
/** The places that are parts of the home page. */
export type HomePlace = Exclude<Place, 'apps' | 'docs' | 'github'>;

const HREF = {
  product: () => homeHref(),
  apps: () => pageHref('apps'),
  start: () => homeHref('start'),
  docs: () => pageHref('docs'),
  github: () => SOURCE,
} satisfies Record<Place, () => string>;

/** `onOpen` scrolls to a part of the home page, if that is where it is. */
export const Nav = ({
  value,
  onOpen,
}: {
  value: Place | undefined;
  onOpen?: (place: HomePlace) => void;
}) => {
  const { nav, hero } = useCopy();
  const labels = {
    product: nav.product,
    apps: nav.apps,
    start: nav.install,
    docs: nav.docs,
    github: (
      <span className="mark-only" role="img" aria-label="GitHub">
        <GitHub />
      </span>
    ),
  };
  const open = (place: Place) => {
    if (onOpen && place !== 'apps' && place !== 'docs' && place !== 'github') onOpen(place);
    else location.assign(HREF[place]());
  };
  const onLogo = (event: MouseEvent) => {
    if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen('product');
  };
  return (
    <>
      <Dock
        pages={PLACES.map((place) => ({
          value: place,
          label: labels[place],
          href: HREF[place](),
        }))}
        value={value}
        brand={<span className="berth" />}
        onValueChange={open}
        labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
      />
      {/* It starts in the corner and moves into the navigation when the scroll goes inside. */}
      <a className="logo" href={homeHref()} aria-label="Tupa" onClick={onLogo}>
        <img src={logoHref()} alt="" width="40" height="40" />
        <span>Tupa</span>
      </a>
    </>
  );
};
