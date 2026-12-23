import { reference } from '../../../../server/api/reference';
import { type Answer, fill, type Ready, RECORDS, type Sample, SAMPLES, send } from './samples';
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

const toolsOf = async (world: World, as: Sample['as']) => {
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
  const examples: Recorded['examples'] = {};
  // Reading first, so that a deleted note is still there for those who read it.
  const order = Object.entries(SAMPLES).toSorted(
    ([a], [b]) => Number(!a.startsWith('GET')) - Number(!b.startsWith('GET')),
  );
  for (const [op, sample] of order) {
    const reads = op.startsWith('GET');
    const own = reads ? world : await openWorld();
    // The path and the body name what the reader sees elsewhere, whichever library answered.
    const same = (text: string) =>
      Object.entries(own.values).reduce(
        (all, [name, value]) => all.replaceAll(value, world.values[name as keyof World['values']]),
        text,
      );
    const answer = await send(own, fill(op, sample, own.values), sample.as);
    examples[op] = {
      ...fill(op, sample, world.values),
      ...(sample.as && { as: sample.as }),
      answer: { ...answer, body: op === 'GET /openapi.json' ? '' : same(answer.body) },
    };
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
  const tools = [...(await toolsOf(world, 'script')), ...(await toolsOf(world, 'app'))];
  return {
    spec: await ask<Spec>(world, '/openapi.json'),
    groups: reference,
    examples,
    types: Object.fromEntries(schemas),
    records,
    tools: [...new Map(tools.toReversed().map((tool) => [tool.name, tool])).values()].toReversed(),
    values: world.values,
  };
};
