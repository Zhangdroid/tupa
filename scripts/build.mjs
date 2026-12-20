import { build } from 'esbuild';
await build({
  entryPoints: ['server/runtime/node.ts'],
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  outfile: 'dist/server.mjs',
  banner: {
    js: "import { createRequire as tupaRequire } from 'node:module'; const require=tupaRequire(import.meta.url)",
  },
});
if (process.argv.includes('--start')) await import('../dist/server.mjs');
