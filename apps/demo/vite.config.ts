import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

/**
 * One file for the service worker, and the engine of its database beside it. `--mode pdf` builds the
 * reader for PDFs, which the worker fetches when it needs it.
 */
export default defineConfig(({ mode }) => ({
  // Inside a worker the address of the page does not exist.
  define: { 'import.meta.url': 'self.location.href' },
  ...(mode !== 'pdf' && {
    resolve: { alias: { unpdf: fileURLToPath(new URL('src/pdf.ts', import.meta.url)) } },
  }),
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: mode === 'pdf' ? 'src/pdf-reader.ts' : 'src/worker.ts',
      ...(mode === 'pdf' && { preserveEntrySignatures: 'strict' as const }),
      output: {
        format: 'iife',
        name: 'tupaPdf',
        entryFileNames:
          mode === 'pdf' ? `demo/assets/pdf-${process.env.VITE_TUPA_DEMO}.js` : 'sw.js',
        // The server lets a browser keep what lies in such a folder.
        assetFileNames: 'demo/assets/[name]-[hash][extname]',
      },
    },
  },
}));
