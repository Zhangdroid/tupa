import { isDemo } from '../demo';

/**
 * Keeps the app that this page belongs to in the browser, so it opens without a connection. The
 * browser allows that on https and on this computer only.
 */
export function keepPages() {
  // In the demo another service worker is the server.
  if (isDemo || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // Each app is built for the path it answers at.
  const app = import.meta.env.BASE_URL.replaceAll('/', '');
  navigator.serviceWorker
    .register('/sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(({ active }) => active?.postMessage({ keep: app }))
    // An older server has no such file, and a private window may refuse it.
    .catch(() => {});
}
