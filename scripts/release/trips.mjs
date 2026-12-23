import { resolve } from 'node:path';
import { build } from 'esbuild';

/**
 * Gives the reviewer of the App Store fresh example trips. `bootstrap` and the owner in `accounts` are
 * needed only when an account is missing. With `files` the account also gets photos, files and notes.
 */
export async function renewTrips(origin, accounts, bootstrap, files) {
  const output = resolve('dist/reviewer.mjs');
  await build({
    entryPoints: ['scripts/release/reviewer.ts'],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    logLevel: 'warning',
  });
  const { prepare } = await import(output);
  // A trip of a week starts today, so it is still under way when the review comes days later.
  const tomorrow = new Date(Date.now() + 86_400_000);
  const trips = await prepare(origin, bootstrap, accounts, tomorrow, files);
  console.log(`${origin} has these trips: ${trips.join(', ')}.`);
}
