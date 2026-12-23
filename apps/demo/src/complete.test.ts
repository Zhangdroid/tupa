import { expect, test } from 'vite-plus/test';

const sources = import.meta.glob<string>(
  [
    '../../*/src/**/*.{ts,tsx}',
    '../../../packages/*/src/**/*.{ts,tsx}',
    '../../../scripts/new-app/template/src/**/*.{ts,tsx}',
  ],
  { query: '?raw', import: 'default', eager: true },
);

/*
 * The demo shows everything a real installation has, because it runs the same code. A page that
 * asks `isDemo` could leave something out again, so each place that does stands here with its reason.
 */
const allowed: Record<string, string> = {
  'packages/account/src/context.tsx': 'starts the server in the browser and says that it is a demo',
  'packages/account/src/demo/index.ts': 'defines it',
  'packages/account/src/demo/only-here.tsx':
    'says next to a code for another device where it leads',
  'packages/account/src/frame.tsx': 'puts its name beside the logo',
  'packages/account/src/offline/index.ts': 'leaves the place of the service worker to that server',
  'packages/account/src/react.tsx': 'fills in the account of the example',
  'packages/app-web/src/records/leader.worker.ts': 'goes on where a browser keeps no files',
  'packages/app-web/src/share/index.tsx': 'says next to a link that nobody else can open it',
};

test('no page leaves something out in the demo', () => {
  const asks = Object.entries(sources)
    .filter(([path, text]) => /\bisDemo\b|VITE_TUPA_DEMO/.test(text) && !path.startsWith('./'))
    .map(([path]) => path.replace(/^(\.\.\/)+/, '').replace(/^(?!packages|scripts)/, 'apps/'))
    .filter((path) => !path.startsWith('apps/demo/'));
  expect(asks.toSorted()).toEqual(Object.keys(allowed).toSorted());
});
