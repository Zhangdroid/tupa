import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // The Tupa server answers API requests on the same address, also in development.
  server: { proxy: { '/v1': process.env.TUPA_SERVER ?? 'http://localhost:8787' } },
  // The build renders its page through this server. In a container, `localhost` can mean
  // IPv6 to the server and IPv4 to the build.
  preview: { host: '127.0.0.1' },
  plugins: [
    // Static files only. The Tupa server hosts them next to its API.
    tanstackStart({ spa: { enabled: true, prerender: { outputPath: '/index' } } }),
    react(),
  ],
});
