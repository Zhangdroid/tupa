import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One server hosts the API and every app, so this app lives under its own path and builds to
// static files. TUPA_SERVER points development at another server.
export default defineConfig({
  base: '/sample/',
  server: { proxy: { '/v1': process.env.TUPA_SERVER ?? 'http://localhost:8787' } },
  // In a container, `localhost` can mean IPv6 to the server and IPv4 to the build.
  preview: { host: '127.0.0.1' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  plugins: [
    tanstackStart({
      router: {
        basepath: '/sample',
        // Without a connection a page that has not been opened yet must open too.
        codeSplittingOptions: { defaultBehavior: [] },
      },
      spa: { enabled: true, prerender: { outputPath: '/index.html' } },
    }),
    react(),
  ],
});
