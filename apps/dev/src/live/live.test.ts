import { expect, it } from 'vite-plus/test';
import { reference } from '../../../../server/api/reference';
import { slugify } from '../api';
import { en, zh } from '../content';
import { groupTools } from '../tools';
import { toolsOf } from './record';
import { callOf, fill, RECORDS, SAMPLES, send, TOOLS } from './samples';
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

it('saves the example of every type', async () => {
  const refused: string[] = [];
  const world = await openWorld();
  for (const [type, payload] of Object.entries(RECORDS)) {
    const ready = fill('POST /v1/records', { body: { type, payload } }, world.values);
    const { status, body } = await send(world, ready, undefined);
    if (status >= 300) refused.push(`${type}: ${status} ${body}`);
  }
  expect(refused).toEqual([]);
}, 60_000);

it('names every part in both languages, explains every tool, and answers a call of it', async () => {
  const world = await openWorld();
  const tools = [...(await toolsOf(world, 'script')), ...(await toolsOf(world, 'app'))];
  const names = [...new Set(tools.map(({ name }) => name))].toSorted();
  expect(Object.keys(TOOLS).toSorted()).toEqual(names);
  for (const { tools } of [en, zh]) expect(Object.keys(tools.about).toSorted()).toEqual(names);
  const parts = reference.map(({ name }) => slugify(name));
  expect(Object.keys(zh.api.parts).toSorted()).toEqual(parts.toSorted());
  const entries = names.map((name) => ({ name, about: '', reads: false }));
  expect(groupTools(entries).map(({ id }) => id)).not.toContain('other');
  const refused: string[] = [];
  for (const name of names) {
    const own = await openWorld();
    const call = callOf(name, TOOLS[name]!);
    const { body } = await send(own, fill('POST /mcp', call, own.values), call.as);
    const { result } = JSON.parse(body) as { result?: { isError?: boolean } };
    if (!result || result.isError) refused.push(`${name}: ${body}`);
  }
  expect(refused).toEqual([]);
}, 90_000);
