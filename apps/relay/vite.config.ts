import { defineConfig } from 'vite-plus';

export default defineConfig({
  /* Everything of the relay lies below this path. The rest of the host belongs to the Trip connector. */
  base: '/my/',
  /* Keeps light-dark(), which the controls use. */
  build: { outDir: 'dist/my', target: 'es2022', cssTarget: 'esnext', assetsInlineLimit: 0 },
});
