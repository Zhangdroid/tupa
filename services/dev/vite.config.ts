import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';
import { api } from './src/api';
import { guidesOf, repository } from './src/repository';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  plugins: [repository(root), api(root, () => guidesOf(root))],
  // It looks for its database engine beside itself, which bundling in advance would move.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  /* Keeps light-dark(), which the controls use. */
  build: { target: 'es2022', cssTarget: 'esnext', assetsInlineLimit: 0 },
  // During development the reports come from `node scripts/deploy/dev-site.mjs start`.
  server: { proxy: { '/data': 'http://127.0.0.1:8788' } },
});
