import { expect, it } from 'vite-plus/test';
import { fill, SAMPLES, send } from './samples';
import { openWorld } from './world';

// The reference prints these answers, and a reader sends the same requests from the page.
it('answers every example of the reference', async () => {
  const refused: string[] = [];
  for (const [op, sample] of Object.entries(SAMPLES)) {
    // Each one meets a fresh library, because some of them delete what others read.
    const world = await openWorld();
    const ready = fill(op, sample, world.values);
    expect(ready.path + (ready.body ?? ''), op).not.toMatch(/\{\w+\}/);
    const { status, body } = await send(world, ready, sample.as);
    if (status >= 300) refused.push(`${op}: ${status} ${body}`);
  }
  expect(refused).toEqual([]);
}, 60_000);
