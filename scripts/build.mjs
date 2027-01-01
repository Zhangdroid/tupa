import { mkdirSync, copyFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { version } from './build/version.mjs';

await build({
  entryPoints: ['server/runtime/node.ts'],
  define: { __TUPA_VERSION__: JSON.stringify(version()) },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  outfile: 'dist/server.mjs',
  banner: {
    js: "import { createRequire as tupaRequire } from 'node:module'; const require=tupaRequire(import.meta.url)",
  },
});
await build({
  entryPoints: {
    connect: 'server/runtime/connector-cli.ts',
    'app-kit': 'server/runtime/app-cli.ts',
  },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  banner: {
    js: "import { createRequire as tupaRequire } from 'node:module'; const require=tupaRequire(import.meta.url)",
  },
});
// The Docker image makes the setup link with it.
await build({
  entryPoints: ['scripts/setup.mjs'],
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  outfile: 'dist/setup.mjs',
});
await build({
  entryPoints: ['server/storage/s3.ts'],
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  outfile: 'dist/recovery-s3.mjs',
});
const resolve = createRequire(import.meta.url).resolve;
await build({
  entryPoints: {
    ocr: 'server/runtime/ocr.cjs',
    engine: join(dirname(resolve('tesseract.js')), 'worker-script/node/index.js'),
  },
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  bundle: true,
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
});
mkdirSync('dist/tessdata', { recursive: true });
for (const lang of ['eng', 'chi_sim']) {
  const root = dirname(resolve('@tesseract.js-data/' + lang));
  copyFileSync(
    join(root, '4.0.0_best_int', lang + '.traineddata.gz'),
    join('dist/tessdata', lang + '.traineddata.gz'),
  );
}
const core = dirname(resolve('tesseract.js-core'));
for (const file of readdirSync(core).filter((f) => f.endsWith('.wasm')))
  copyFileSync(join(core, file), join('dist', file));
if (process.argv.includes('--start')) await import('../dist/server.mjs');
