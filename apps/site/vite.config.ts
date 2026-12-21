import { defineConfig } from 'vite-plus';

/* Relative paths, so the same build runs at any address. */
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0 },
  worker: { format: 'es' },
});
