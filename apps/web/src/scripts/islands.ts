// Hydrates the Liquid Glass islands that components/Island.astro rendered.
// Outer islands come first in document order, so a card reads back its own
// HTML before an island inside it is hydrated.

import { createElement } from 'react';
import { hydrateRoot } from 'react-dom/client';

import { HTML_SLOT, islands, type IslandName } from '../islands';

for (const host of document.querySelectorAll<HTMLElement>('tupa-island')) {
  const name = host.dataset.name as IslandName | undefined;
  if (name === undefined || !(name in islands)) continue;
  const props = JSON.parse(host.dataset.props ?? '{}') as Record<string, unknown>;
  const slot = host.querySelector(`[${HTML_SLOT}]`);
  if (slot !== null && slot.closest('tupa-island') === host) props.html = slot.innerHTML;
  // The page's formatting leaves whitespace around the island, which React did not render.
  for (const node of [...host.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === '') node.remove();
  }
  const component = islands[name] as (
    props: Record<string, unknown>,
  ) => ReturnType<typeof createElement>;
  hydrateRoot(host, createElement(component, props));
}
