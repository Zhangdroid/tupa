import type { SceneName } from './names';

/**
 * Still pictures of the scenes at dusk, for a card in a row of photos. `tall` keeps its lower third
 * free for words, `wide` its left half. They were taken from the renderer in the dark `dusk` palette.
 */
export const coverOf = (scene: SceneName, shape: 'tall' | 'wide') =>
  new URL(`./covers/${scene}-${shape}.webp`, import.meta.url).href;
