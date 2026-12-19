import { RuleTester } from 'vite-plus/lint/plugins-dev';
import { describe, it } from 'vite-plus/test';

import plugin from './tupa.js';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run('tupa/no-color-literal', plugin.rules['no-color-literal'], {
  valid: [
    'const c = theme.color.text.primary;',
    "const label = '#1 pick';",
    "const t = 'transparent';",
    'const c = `${theme.color.bg.canvas}`;',
  ],
  invalid: [
    { code: "const c = '#FFF';", errors: [{ messageId: 'color' }] },
    { code: "const c = '#1e1b18';", errors: [{ messageId: 'color' }] },
    { code: "const c = 'rgba(0, 0, 0, 0.4)';", errors: [{ messageId: 'color' }] },
    { code: 'const c = `oklch(0.7 0.1 140)`;', errors: [{ messageId: 'color' }] },
  ],
});

tester.run('tupa/no-raw-style-number', plugin.rules['no-raw-style-number'], {
  valid: [
    'const s = { padding: space.lg, gap: space.sm };',
    'const s = { margin: 0 };',
    'const s = { width: 120, height: 44, flex: 1, opacity: 0.5 };',
  ],
  invalid: [
    { code: 'const s = { padding: 16 };', errors: [{ messageId: 'number' }] },
    { code: 'const s = { marginHorizontal: -8 };', errors: [{ messageId: 'number' }] },
    { code: "const s = { 'borderRadius': 12, fontSize: 17 };", errors: 2 },
  ],
});
