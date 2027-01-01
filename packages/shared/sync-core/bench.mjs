// Run from the repository root with the pre-Rust commit available locally.
// Measure just the decision, including the real wrapper. No network or database.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { chromium, webkit } from 'playwright-core';

const path = 'packages/web/app/src/records/generated/sync.ts';
const baseline = execFileSync(
  'git',
  ['show', 'd0a2f740:packages/app-web/src/records/generated/sync.ts'],
  { encoding: 'utf8' },
);
const bindings = readFileSync('packages/typescript/sdk/src/generated/core.ts', 'utf8');
const current = readFileSync(path, 'utf8').replace("import { core } from '@tupa/sdk/core';", '');
const source = (ts) => stripTypeScriptTypes(ts).replaceAll('export function ', 'function ');
const harness = [
  source(baseline).replace('function syncPlan', 'function previous'),
  source(bindings),
  source(current),
].join('\n');
const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'));
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase()] });
  try {
    const first = [];
    for (let i = 0; i < 11; i++) {
      const page = await browser.newPage();
      await page.addScriptTag({ content: harness });
      first.push(
        await page.evaluate(() => {
          const start = performance.now();
          window.syncPlan({ cursor: 1, latest: 1 });
          return performance.now() - start;
        }),
      );
      await page.close();
    }
    const page = await browser.newPage();
    await page.addScriptTag({ content: harness });
    const times = await page.evaluate((fixtures) => {
      const inputs = Array.from({ length: 1000 }, (_, i) => {
        const [, shared, listed, complete, viewer, pending, retry, cursor, latest, action] =
          fixtures[i % fixtures.length];
        const zone = {
          shared,
          listed,
          complete,
          viewer,
          pending,
          retry,
          cursor,
          latest: latest ?? undefined,
        };
        if (window.syncPlan(zone) !== action || window.previous(zone) !== action)
          throw Error('Different decisions');
        return zone;
      });
      function measure(fn) {
        let sum = 0;
        const start = performance.now();
        for (let i = 0; i < 500; i++) {
          for (const zone of inputs) sum += fn(zone).length;
        }
        return { ms: (performance.now() - start) / 500, sum };
      }
      const samples = { previous: [], syncPlan: [] };
      for (let i = 0; i < 26; i++) {
        const order = Object.keys(samples);
        if (i % 2) order.reverse();
        const [a, b] = order.map((key) => {
          const result = measure(window[key]);
          if (i >= 5) samples[key].push(result.ms);
          return result.sum;
        });
        if (a !== b) throw Error('Different results');
      }
      return samples;
    }, cases);
    console.log(engine.name(), browser.version(), {
      firstDecisionMs: median(first),
      previousMsPer1000: median(times.previous),
      rustMsPer1000: median(times.syncPlan),
    });
  } finally {
    await browser.close();
  }
}
