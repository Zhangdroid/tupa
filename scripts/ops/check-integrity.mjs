import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { readArchive } from './archive.mjs';

export async function inspectArchive(directory) {
  // Bundle only trusted local schema code. The archive is always data.
  const compiled = await build({
    entryPoints: [
      fileURLToPath(new URL('../../packages/typescript/schemas/src/integrity.ts', import.meta.url)),
    ],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    write: false,
    logLevel: 'silent',
  });
  const { inspectZone } = await import(
    'data:text/javascript;base64,' +
      Buffer.from(compiled.outputFiles[0].contents).toString('base64')
  );
  const { records } = await readArchive(directory);
  return inspectZone(records);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    console.error('Usage: node scripts/ops/check-integrity.mjs ARCHIVE_DIRECTORY');
    process.exitCode = 2;
  } else {
    try {
      const result = await inspectArchive(process.argv[2]);
      console.log(JSON.stringify(result));
      process.exitCode = result.errors ? 1 : 0;
    } catch {
      console.error(
        'Unable to inspect this archive. Check local dependencies and run archive verification.',
      );
      process.exitCode = 2;
    }
  }
}
