import { expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { createModels, modelsFromEnvironment } from './service';
import { defineTask, chatTask, type ModelAdapter } from './contracts';

const endpoint = 'https://gateway.example/tenant/ai/v1/chat/completions';
const profile = {
  version: 1 as const,
  id: 'desk',
  protocol: 'chat-completions',
  model: 'some-org/some-model',
  endpoint,
  tasks: ['chat'],
};
const input = { messages: [{ role: 'user', content: 'test' }], maxTokens: 32 };
const call = { version: 1, task: 'chat', model: 'desk', input };
it('routes by configured protocol with an exact approved endpoint and separate gateway headers', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () => new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n'),
  );
  const models = createModels({
    profiles: [profile],
    secrets: { desk: { apiKey: 'fixture', headers: { 'cf-aig-gateway-id': 'gateway-test' } } },
    fetch,
  });
  expect(JSON.stringify(models.list())).not.toContain('fixture');
  await expect(models.invoke(call)).rejects.toThrow('remote_approval_required');
  await expect(models.invoke({ ...call, approvedEndpoint: endpoint + '/other' })).rejects.toThrow(
    'remote_approval_required',
  );
  await expect(models.invoke({ ...call, model: 'other' })).rejects.toThrow('model_not_found');
  await expect(models.invoke({ ...call, task: 'other' })).rejects.toThrow('task_not_supported');
  await expect(models.invoke({ ...call, endpoint: 'https://other.example' })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  const response = await models.invoke({ ...call, approvedEndpoint: endpoint });
  expect(response.output).toMatchObject({ text: 'ok' });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe(endpoint);
  expect(init?.redirect).toBe('manual');
  expect(JSON.parse(init?.body as string)).toMatchObject({ model: 'some-org/some-model' });
  expect(new Headers(init?.headers).get('cf-aig-gateway-id')).toBe('gateway-test');
  expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fixture');
});
it('allows an arbitrary local model through a compatible server and honors cancellation', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('data: [DONE]\n\n'));
  const models = createModels({
    profiles: [{ ...profile, endpoint: 'http://localhost:8080/custom-chat' }],
    fetch,
  });
  await expect(models.invoke(call, AbortSignal.abort())).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  await models.invoke(call);
  expect(fetch.mock.calls[0]?.[0]).toBe('http://localhost:8080/custom-chat');
});
it('installs a task with its own input and output schemas without changing the router', async () => {
  const execute = vi.fn(async ({ value }: { value: string }) => ({ count: value.length }));
  const task = defineTask(
    'example.count',
    z.strictObject({ value: z.string() }),
    z.strictObject({ count: z.int() }),
    execute,
  );
  const adapters: ModelAdapter[] = [
    { id: 'example', version: 1, transport: 'in-process', tasks: [task] },
  ];
  const models = modelsFromEnvironment(
    {
      TUPA_MODELS: JSON.stringify([
        { version: 1, id: 'meter', protocol: 'example', model: 'custom', tasks: ['example.count'] },
      ]),
    },
    adapters,
  );
  expect(models.list()[0]?.contracts['example.count']).toHaveProperty('input');
  expect(createModels().list()).toEqual([]);
  const body = { version: 1, model: 'meter', task: 'example.count', input: { value: 'hello' } };
  await expect(models.invoke({ ...body, input: { value: 5 } })).rejects.toThrow();
  expect(execute).not.toHaveBeenCalled();
  expect((await models.invoke(body)).output).toEqual({ count: 5 });
});
it('rejects duplicate drivers, invalid versions, task conflicts and unsupported profiles', () => {
  const adapter: ModelAdapter = {
    id: 'test',
    version: 1,
    transport: 'in-process',
    tasks: [chatTask(async () => ({ text: '', reason: 'stop' }))],
  };
  expect(() => createModels({ adapters: [adapter, adapter] })).toThrow();
  expect(() => createModels({ profiles: [profile, profile] })).toThrow();
  expect(() => createModels({ profiles: [{ ...profile, protocol: 'no-such-driver' }] })).toThrow();
  expect(() =>
    createModels({ profiles: [{ ...profile, endpoint: 'http://public.example/v1' }] }),
  ).toThrow();
  expect(() => createModels({ profiles: [{ ...profile, tasks: ['unknown'] }] })).toThrow();
  expect(() => modelsFromEnvironment({ TUPA_MODELS: '[{"version":2}]' })).toThrow(
    'invalid_model_configuration',
  );
  expect(() =>
    createModels({
      adapters: [
        { ...adapter, tasks: [defineTask('chat', z.string(), z.string(), async (x) => x)] },
      ],
    }),
  ).toThrow('conflicting_task_schema');
});
it('blocks a different destination and hides driver errors', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const models = createModels({
    fetch,
    profiles: [{ ...profile, protocol: 'bridge' }],
    adapters: [
      {
        version: 1,
        id: 'bridge',
        transport: 'http',
        tasks: [
          chatTask(async (_, ctx) => {
            await ctx.fetch('https://other.example');
            throw Error('provider secret');
          }),
        ],
      },
    ],
  });
  await expect(models.invoke({ ...call, approvedEndpoint: endpoint })).rejects.toThrow(
    'model_failed',
  );
  expect(fetch).not.toHaveBeenCalled();
});
it('validates the result before exposing it to a caller', async () => {
  const models = createModels({
    profiles: [
      { version: 1, id: 'desk', protocol: 'bridge', model: 'fixture', tasks: ['test.count'] },
    ],
    adapters: [
      {
        id: 'bridge',
        version: 1,
        transport: 'in-process',
        tasks: [defineTask('test.count', z.string(), z.int().positive(), async () => -1)],
      },
    ],
  });
  await expect(models.invoke({ ...call, task: 'test.count', input: 'x' })).rejects.toThrow(
    'model_failed',
  );
});

it('keeps AI off by default, binds only the chosen service and accepts a model override', () => {
  expect(modelsFromEnvironment({ OPENAI_API_KEY: 'unused' }).list()).toEqual([]);
  expect(modelsFromEnvironment({ TUPA_AI: 'off', TUPA_MODELS: 'bad' }).list()).toEqual([]);
  expect(() => modelsFromEnvironment({ TUPA_AI: 'openai', DEEPSEEK_API_KEY: 'wrong' })).toThrow(
    'invalid_model_configuration',
  );
  expect(modelsFromEnvironment({ TUPA_AI: 'local' }).list()[0]).toMatchObject({
    id: 'default',
    requiresApproval: false,
    protocol: 'ollama-chat',
  });
  const models = modelsFromEnvironment({
    TUPA_AI: 'anthropic',
    TUPA_AI_MODEL: 'provider-id',
    ANTHROPIC_API_KEY: 'private-test',
  });
  expect(models.list()[0]).toMatchObject({
    model: 'provider-id',
    requiresApproval: true,
    protocol: 'messages',
  });
  expect(JSON.stringify(models.list())).not.toContain('private-test');
});

it('preflights exact input and routing without invocation, credential disclosure or approval', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('data: [DONE]\n\n'));
  const authorizeTask = vi.fn(async () => true);
  const create = (model: string) =>
    createModels({
      profiles: [{ ...profile, model }],
      fetch,
      authorizeTask,
      secrets: { desk: { apiKey: 'sensitive-key' } },
    });
  const gateway = create('first');
  const request = {
    ...call,
    version: 1 as const,
    input: { ...input, messages: [{ role: 'user', content: 'sensitive-message 中文' }] },
  };
  const plan = await gateway.preview(request);
  expect(plan).toMatchObject({
    destination: 'remote',
    requiresApproval: true,
    endpoint,
    runtimeModel: 'first',
    inputBytes: new TextEncoder().encode(JSON.stringify(request.input)).length,
  });
  expect(JSON.stringify(plan)).not.toContain('sensitive');
  await expect(gateway.preview({ ...request, input: {} })).rejects.toThrow();
  const checked = { ...request, expectedPlan: plan.fingerprint };
  await expect(gateway.invoke(checked)).rejects.toThrow('remote_approval_required');
  const approved = { ...checked, approvedEndpoint: endpoint };
  await expect(gateway.invoke({ ...approved, input })).rejects.toThrow('inference_plan_changed');
  await expect(create('second').invoke(approved)).rejects.toThrow('inference_plan_changed');
  expect(fetch).not.toHaveBeenCalled();
  expect(authorizeTask).not.toHaveBeenCalled();
  await gateway.invoke(approved);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(authorizeTask).toHaveBeenCalledTimes(1);
});
