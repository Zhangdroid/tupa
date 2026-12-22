import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

/* Relative paths, so the same build runs at any address. */
export default defineConfig({
  base: './',
  /* Keeps light-dark(), which the controls use. A replacement for it would ignore setScheme(). */
  build: { target: 'es2022', cssTarget: 'esnext', assetsInlineLimit: 0 },
  worker: { format: 'es' },
  resolve: {
    alias: [
      /* The small font file of this page takes the place of the full one. See scripts/font.py. */
      {
        find: '../../fonts/fonts.css',
        replacement: fileURLToPath(new URL('./src/fonts.css', import.meta.url)),
      },
    ],
  },
});
