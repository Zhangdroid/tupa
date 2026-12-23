import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';
import { repository } from './src/repository';

export default defineConfig({
  plugins: [repository(fileURLToPath(new URL('../..', import.meta.url)))],
  /* Keeps light-dark(), which the controls use. */
  build: { target: 'es2022', cssTarget: 'esnext', assetsInlineLimit: 0 },
  // During development the reports come from `node scripts/dev-site.mjs start`.
  server: { proxy: { '/data': 'http://127.0.0.1:8788' } },
});
