import { expect, test } from 'vite-plus/test';

const sources = import.meta.glob<string>(
  [
    '../../../apps/*/web/**/*.{ts,tsx}',
    '../../../services/*/src/**/*.{ts,tsx}',
    '../../../packages/web/{core,ui,map}/**/*.{ts,tsx}',
    '../../../packages/{web,shared}/*/src/**/*.{ts,tsx}',
    '../../../scripts/new-app/template/web/**/*.{ts,tsx}',
  ],
  { query: '?raw', import: 'default', eager: true },
);

/*
 * The demo shows everything a real installation has, because it runs the same code. A page that
 * asks `isDemo` could leave something out again, so each place that does stands here with its reason.
 */
const allowed: Record<string, string> = {
  'packages/web/account/src/context.tsx':
    'starts the server in the browser and says that it is a demo',
  'packages/web/account/src/demo/index.ts': 'defines it',
  'packages/web/account/src/demo/only-here.tsx':
    'says next to a code for another device where it leads',
  'packages/web/account/src/frame.tsx': 'puts its name beside the logo',
  'packages/web/account/src/offline/index.ts':
    'leaves the place of the service worker to that server',
  'packages/web/account/src/react.tsx': 'fills in the account of the example',
  'packages/web/core/records/leader.worker.ts': 'goes on where a browser keeps no files',
  'packages/web/ui/sharing/index.tsx': 'says next to a link that nobody else can open it',
};

test('no page leaves something out in the demo', () => {
  const asks = Object.entries(sources)
    .filter(([path, text]) => /\bisDemo\b|VITE_TUPA_DEMO/.test(text) && !path.startsWith('./'))
    .map(([path]) => path.replace(/^(\.\.\/)+/, ''))
    .filter((path) => !path.startsWith('services/demo/'));
  expect(asks.toSorted()).toEqual(Object.keys(allowed).toSorted());
});
