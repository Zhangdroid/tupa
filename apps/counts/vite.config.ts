import { defineConfig } from 'vite-plus';

export default defineConfig({
  /* Keeps light-dark(), which the controls use. */
  build: { target: 'es2022', cssTarget: 'esnext', assetsInlineLimit: 0 },
});
