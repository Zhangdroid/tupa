import { defineConfig } from 'vite-plus';

/** One file for the service worker, and the engine of its database beside it. */
export default defineConfig({
  // Inside a worker the address of the page does not exist.
  define: { 'import.meta.url': 'self.location.href' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: 'src/worker.ts',
      output: {
        format: 'iife',
        entryFileNames: 'sw.js',
        // The server lets a browser keep what lies in such a folder.
        assetFileNames: 'demo/assets/[name]-[hash][extname]',
      },
    },
  },
});
