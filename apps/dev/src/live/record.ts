import { reference } from '../../../../server/api/reference';
import {
  type Answer,
  callOf,
  fill,
  type Ready,
  RECORDS,
  type Sample,
  SAMPLES,
  send,
  TOOLS,
} from './samples';
import { openWorld, type World } from './world';

/** What the build asks a running server about itself, so that no page can describe another one. */
export interface Recorded {
  spec: Spec;
  groups: typeof reference;
  examples: Record<string, Example>;
  types: Record<string, Schema>;
  /** How a record of a type is saved, by the type. */
  records: Record<string, Example>;
  tools: Tool[];
  /** A call of each tool, by its name. */
  calls: Record<string, Example>;
  /** Values of the library that the examples name. A server started later has others in their place. */
  values: Record<string, string>;
}
export interface Example extends Ready {
  as?: Sample['as'];
  answer: Answer;
}
export interface Tool {
  name: string;
  description: string;
  inputSchema: Schema;
  annotations?: { readOnlyHint?: boolean };
}
export type Schema = Record<string, unknown>;
export interface Spec {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
}
export interface Operation {
  summary: string;
  description?: string;
  tags: string[];
  security: unknown[];
  parameters: {
    name: string;
    in: string;
    required?: boolean;
    description?: string;
    schema: Schema;
  }[];
  requestBody?: { content: Record<string, { schema: Schema }> };
  responses: Record<string, { content?: Record<string, { schema: Schema }> }>;
}

const ask = async <T>(world: World, path: string) =>
  JSON.parse((await send(world, { method: 'GET', path, headers: {} }, undefined)).body) as T;

export const toolsOf = async (world: World, as: Sample['as']) => {
  const request: Ready = {
    method: 'POST',
    path: '/mcp',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  };
  const { body } = await send(world, request, as);
  return (JSON.parse(body) as { result: { tools: Tool[] } }).result.tools;
};

export const record = async (): Promise<Recorded> => {
  const world = await openWorld();
  /** Reading leaves the library as it is. Everything else gets a fresh one. */
  const answerOf = async (op: string, sample: Sample, reads: boolean): Promise<Example> => {
    const own = reads ? world : await openWorld();
    // The path and the body name what the reader sees elsewhere, whichever library answered.
    const same = (text: string) =>
      Object.entries(own.values).reduce(
        (all, [name, value]) => all.replaceAll(value, world.values[name as keyof World['values']]),
        text,
      );
    const answer = await send(own, fill(op, sample, own.values), sample.as);
    return {
      ...fill(op, sample, world.values),
      ...(sample.as && { as: sample.as }),
      answer: { ...answer, body: op === 'GET /openapi.json' ? '' : same(answer.body) },
    };
  };
  const examples: Recorded['examples'] = {};
  // Reading first, so that a deleted note is still there for those who read it.
  const order = Object.entries(SAMPLES).toSorted(
    ([a], [b]) => Number(!a.startsWith('GET')) - Number(!b.startsWith('GET')),
  );
  for (const [op, sample] of order) {
    examples[op] = await answerOf(op, sample, op.startsWith('GET'));
  }
  const { types } = await ask<{ types: string[] }>(world, '/v1/schemas');
  const schemas = await Promise.all(
    types.map(
      async (type) =>
        [type, (await ask<{ payload: Schema }>(world, `/v1/schemas/${type}`)).payload] as const,
    ),
  );
  const records: Recorded['records'] = {};
  const saving = await openWorld();
  for (const [type, payload] of Object.entries(RECORDS)) {
    const sample = { body: { type, payload } };
    const answer = await send(saving, fill('POST /v1/records', sample, saving.values), undefined);
    records[type] = { ...fill('POST /v1/records', sample, world.values), answer };
  }
  const listed = [...(await toolsOf(world, 'script')), ...(await toolsOf(world, 'app'))];
  // The first of two with one name is that of a script, which may do more.
  const tools = [...new Map(listed.toReversed().map((tool) => [tool.name, tool])).values()];
  tools.reverse();
  const calls: Recorded['calls'] = {};
  for (const { name, annotations } of tools)
    if (TOOLS[name])
      calls[name] = await answerOf(
        'POST /mcp',
        callOf(name, TOOLS[name]),
        annotations?.readOnlyHint ?? false,
      );
  return {
    spec: await ask<Spec>(world, '/openapi.json'),
    groups: reference,
    examples,
    types: Object.fromEntries(schemas),
    records,
    tools,
    calls,
    values: world.values,
  };
};
