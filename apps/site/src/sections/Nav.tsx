import { Dock } from '@tupa/controls';
import type { MouseEvent } from 'react';
import { homeHref, logoHref, pageHref } from '../address';
import { useCopy } from '../content';

/**
 * The places of the whole website, on every page the same. Keep it at five at most: a new app goes
 * under Apps, a policy or a way to get help into the footer. See "The navigation" in README.md.
 */
const PLACES = ['product', 'apps', 'start', 'docs'] as const;
export type Place = (typeof PLACES)[number];
/** The places that are parts of the home page. */
export type HomePlace = Exclude<Place, 'docs'>;

const HREF = {
  product: () => homeHref(),
  apps: () => homeHref('apps'),
  start: () => homeHref('start'),
  docs: () => pageHref('docs'),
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
  const labels = { product: nav.product, apps: nav.apps, start: nav.install, docs: nav.docs };
  const open = (place: Place) => {
    if (onOpen && place !== 'docs') onOpen(place);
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
