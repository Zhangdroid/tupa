import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The manifest supplies the same path for the server, Vite and the router. Home owns /. */
export function webApp(path?: string) {
  return defineConfig({
    ...(path && {
      base: `/${path}/`,
      optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
      worker: { format: 'es' as const },
    }),
    server: { proxy: { '/v1': process.env.TUPA_SERVER ?? 'http://localhost:8787' } },
    // In a container, localhost can mean IPv6 to the server and IPv4 to the build.
    preview: { host: '127.0.0.1' },
    plugins: [
      tanstackStart({
        srcDirectory: 'web',
        ...(path && {
          router: {
            basepath: `/${path}`,
            // An unvisited page must still open offline.
            codeSplittingOptions: { defaultBehavior: [] },
          },
        }),
        spa: { enabled: true, prerender: { outputPath: path ? '/index.html' : '/index' } },
      }),
      react(),
    ],
  });
}
