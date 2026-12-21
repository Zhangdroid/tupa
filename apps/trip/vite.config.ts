import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

// One server hosts the API and every app, so this app lives under its own path and builds to
// static files. TUPA_SERVER points development at another server.
export default defineConfig({
  base: '/trip/',
  server: { proxy: { '/v1': process.env.TUPA_SERVER ?? 'http://localhost:8787' } },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  plugins: [
    tanstackStart({
      router: { basepath: '/trip' },
      spa: { enabled: true, prerender: { outputPath: '/index.html' } },
    }),
    react(),
  ],
});
