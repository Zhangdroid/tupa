import { Foot } from '@tupa/controls/site';
import type { MouseEvent } from 'react';
import { DEV, homeHref, pageHref, SOURCE } from '../address';
import type { Part } from '../App';
import { useCopy } from '../content';
import { Lines } from './Lines';

/** The end of every page. `onOpen` scrolls to a part of the home page, if that is where it is. */
export const Footer = ({ onOpen }: { onOpen?: (part: Part) => void }) => {
  const { nav, footer } = useCopy();
  const go = (part: Part) => (event: MouseEvent) => {
    if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onOpen(part);
  };
  return (
    <Foot
      line={<Lines of={footer.line} />}
      groups={[
        {
          title: footer.explore,
          links: [
            ...(['home', 'agents'] as const).map((part) => ({
              label: nav[part],
              href: homeHref(part),
              onClick: go(part),
            })),
            { label: nav.apps, href: pageHref('apps') },
            { label: nav.install, href: pageHref('install') },
          ],
        },
        {
          title: footer.more,
          links: [
            { label: nav.docs, href: pageHref('docs') },
            { label: footer.developers, href: DEV },
            { label: 'GitHub', href: SOURCE },
            { label: footer.support, href: pageHref('support') },
            { label: footer.privacy, href: pageHref('privacy') },
            { label: footer.terms, href: pageHref('terms') },
          ],
        },
      ]}
      note={footer.source}
      top={footer.top}
      {...(onOpen && { onTop: () => onOpen('top') })}
    />
  );
};
