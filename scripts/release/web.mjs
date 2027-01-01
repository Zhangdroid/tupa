import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** A missing route can answer 200 with Home. Check the ID and revision together. */
export function webChecks(shell) {
  const manifest = readFileSync(join(dirname(shell), 'web-apps.json'), 'utf8');
  const { apps, version } = JSON.parse(manifest);
  if (!apps.includes('home') || !version) throw Error('Missing Home or web build version');
  return [
    ['/web-apps.json', 200, manifest],
    ...apps.map((id) => [
      id === 'home' ? '/' : '/' + id + '/',
      200,
      `<meta name="tupa-version" content="${version}"/><meta name="tupa-app" content="${id}"/>`,
    ]),
  ];
}
