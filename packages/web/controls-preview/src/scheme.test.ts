import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, test } from 'vite-plus/test';

test('a chosen color scheme wins over the system in a production build', async () => {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      rollupOptions: {
        input: fileURLToPath(
          new URL('../../../shared/design/tokens/generated/tokens.css', import.meta.url),
        ),
      },
    },
  });
  const outputs = [result].flat().flatMap((item) => ('output' in item ? item.output : []));
  const css = outputs.map((file) => ('source' in file ? String(file.source) : '')).join('');
  // The build replaces light-dark() with variables that each scheme has to switch.
  const rule = (theme: string) =>
    new RegExp(`(?:^|\\})\\[data-theme=["']?${theme}["']?\\]\\{([^}]*)\\}`).exec(css)?.[1];
  const replaced = css.includes('--lightningcss-dark');
  expect(rule('dark')).toContain(replaced ? '--lightningcss-dark:initial' : 'color-scheme:dark');
  expect(rule('light')).toContain(replaced ? '--lightningcss-light:initial' : 'color-scheme:light');
});
