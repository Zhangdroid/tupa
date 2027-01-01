import { useSyncExternalStore } from 'react';
import { type Platform, PLATFORMS } from './report';

const KEY = 'tupa-platform';
const find = (name: string | null) => PLATFORMS.find((one) => one === name);
const read = () => {
  const named = find(new URLSearchParams(location.search).get('on'));
  try {
    return named ?? find(localStorage.getItem(KEY)) ?? 'Web';
  } catch {
    return named ?? 'Web';
  }
};
let chosen: Platform | undefined;
const waiting = new Set<() => void>();
const get = () => (chosen ??= read());

/** The next pages open with it too. */
export const keepPlatform = (platform: Platform) => {
  chosen = platform;
  try {
    localStorage.setItem(KEY, platform);
  } catch {
    // It lasts until the page is closed.
  }
  for (const tell of waiting) tell();
};
/** Also puts it into the address, which someone may pass on. */
export const choosePlatform = (platform: Platform) => {
  keepPlatform(platform);
  history.replaceState(history.state, '', `${location.pathname}?on=${platform}`);
};
export const usePlatform = () =>
  useSyncExternalStore((tell) => {
    waiting.add(tell);
    return () => waiting.delete(tell);
  }, get);
