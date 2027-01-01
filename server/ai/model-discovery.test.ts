import { it, expect, vi } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import {
  prepareModelCheck,
  compatibleModels,
  checkModelSelection,
  LocalModelUsage,
} from '@tupa/sdk/models';
import { createModels } from './service';
import { chatTask } from './contracts';
import { id } from '../core/platform';

const scope = {
  origin: 'https://cloud.example',
  accountId: id(),
  zoneId: id(),
  appId: 'example.reader',
};
const profile = {
  version: 1 as const,
  id: 'remote',
  protocol: 'chat-completions',
  model: 'private/runtime',
  endpoint: 'https://models.example/private',
  tasks: ['chat'],
};
async function setup() {
  const execute = vi.fn(async () => ({ text: 'example', reason: 'stop' }));
  const fetch = vi.fn<typeof globalThis.fetch>();
  const models = createModels({
    profiles: [
      profile,
      { ...profile, id: 'local', endpoint: 'http://127.0.0.1:8000/chat' },
      { version: 1, id: 'inside', model: 'fixture', protocol: 'example', tasks: ['chat'] },
    ],
    adapters: [{ version: 1, id: 'example', transport: 'in-process', tasks: [chatTask(execute)] }],
    secrets: { remote: { apiKey: 'private-fixture-key' } },
    fetch,
  });
  const catalog = { version: 1 as const, items: models.list() };
  const plan = await models.preview({
    version: 1,
    task: 'chat',
    model: 'remote',
    input: { messages: [{ role: 'user', content: 'private-prompt' }], maxTokens: 12 },
  });
  return { catalog, plan, execute, fetch, models };
}
it('matches explicit tasks and destinations without executing inference or picking a fallback', async () => {
  const { catalog, plan, execute, fetch } = await setup();
  const choices = compatibleModels(catalog, 'chat');
  expect(choices.map((row) => row.destination)).toEqual(['remote', 'loopback', 'in-process']);
  expect(compatibleModels(catalog, 'embed')).toEqual([]);
  expect(compatibleModels(catalog, 'chat', { protocol: 'example', destination: 'remote' })).toEqual(
    [],
  );
  expect(compatibleModels(catalog, 'chat', { destination: 'loopback' })).toEqual([choices[1]]);
  checkModelSelection(choices[0]!, plan);
  expect(() =>
    checkModelSelection(choices[0]!, { ...plan, endpoint: 'https://changed.example' }),
  ).toThrow('model_selection_changed');
  expect(() => checkModelSelection(choices[1]!, plan)).toThrow('model_selection_changed');
  expect(fetch).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
});
it('checks only the approved model once, with a fixed synthetic prompt and a private result', async () => {
  const { catalog, models, fetch } = await setup();
  const selected = compatibleModels(catalog, 'chat')[0]!;
  const client = new TupaClient(scope.origin, undefined, async (url, init) => {
    const request = JSON.parse(init?.body as string);
    if (url instanceof URL && url.pathname === '/v1/ai/plan')
      return Response.json(await models.preview(request));
    expect(request.input).toEqual({
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      maxTokens: 8,
    });
    expect(request.expectedPlan).toEqual(
      (
        await models.preview({
          version: 1,
          task: 'chat',
          model: 'remote',
          input: request.input,
        })
      ).fingerprint,
    );
    return Response.json(await models.invoke(request));
  });
  const check = await prepareModelCheck(client, selected);
  expect(check.plan.endpoint).toBe(profile.endpoint);
  await expect(check.run({ confirmed: true })).rejects.toThrow('remote_approval_required');
  await expect(
    check.run({ confirmed: true, approvedEndpoint: 'https://other.example' }),
  ).rejects.toThrow('remote_approval_required');
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(
    new Response('data: {"choices":[{"delta":{"content":"private reply"}}]}\n\ndata: [DONE]\n\n'),
  );
  const approval = { confirmed: true, approvedEndpoint: profile.endpoint };
  const result = check.run(approval);
  await expect(check.run(approval)).rejects.toThrow('model_check_used');
  await expect(result).resolves.toEqual({ state: 'ok' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('discards a prepared check on sign-out, cancellation or settings changes and hides errors', async () => {
  const { catalog, models } = await setup();
  const selected = compatibleModels(catalog, 'chat')[2]!;
  const invoke = vi.fn(async () => Response.json({ error: 'private error' }, { status: 502 }));
  const client = new TupaClient(scope.origin, undefined, async (url, init) =>
    url instanceof URL && url.pathname === '/v1/ai/plan'
      ? Response.json(await models.preview(JSON.parse(init?.body as string)))
      : invoke(),
  );
  const prepare = () => prepareModelCheck(client, selected);
  await expect(prepareModelCheck(client, { ...selected, runtimeModel: 'changed' })).rejects.toThrow(
    'model_selection_changed',
  );
  const cancelled = await prepare();
  // A plain JavaScript caller must confirm even an in-process check.
  await expect(cancelled.run({ confirmed: false })).rejects.toThrow('confirmation_required');
  await expect(cancelled.run({ confirmed: true }, AbortSignal.abort())).resolves.toEqual({
    state: 'cancelled',
  });
  const expired = await prepare();
  client.credentials = { accessToken: 'another' };
  await expect(expired.run({ confirmed: true })).rejects.toThrow('session_changed');
  expect(invoke).not.toHaveBeenCalled();
  const failed = await prepare();
  await expect(failed.run({ confirmed: true })).resolves.toEqual({ state: 'failed' });
  expect(invoke).toHaveBeenCalledTimes(1);
  client.credentials = { accessToken: 'old', refreshToken: 'refresh' };
  invoke.mockResolvedValueOnce(Response.json({ error: 'expired' }, { status: 401 }));
  const rejected = await prepare();
  await expect(rejected.run({ confirmed: true })).resolves.toEqual({ state: 'failed' });
  expect(invoke).toHaveBeenCalledTimes(2);
});

it('rejects ambiguous aliases, incomplete contracts and false locality claims', async () => {
  const { catalog } = await setup();
  const item = catalog.items[0]!;
  for (const items of [
    [item, item],
    [{ ...item, contracts: {} }],
    [{ ...item, contracts: { chat: { input: null, output: {} } } }],
    [{ ...item, requiresApproval: false }],
    [{ ...item, endpoint: 'https://user:secret@example.test' }],
  ]) {
    expect(() => compatibleModels({ version: 1, items }, 'chat')).toThrow();
  }
});
it('aggregates optional reports per alias once and drops late callbacks after clearing', async () => {
  const { plan } = await setup();
  const usage = new LocalModelUsage(scope);
  const finish = usage.begin(scope, plan);
  expect(finish('success', { inputTokens: 5, outputTokens: 7, totalTokens: 12 })).toBe(true);
  expect(finish('failed')).toBe(false);
  usage.begin(scope, plan)('success');
  usage.begin(scope, plan)('cancelled');
  usage.begin(scope, plan)('failed', { inputTokens: -1, outputTokens: 4, totalTokens: 3 });
  const [row] = usage.summary(scope);
  expect(row).toMatchObject({
    task: 'chat',
    model: 'remote',
    destination: 'remote',
    success: 2,
    cancelled: 1,
    failed: 1,
    reports: 1,
    inputTokens: 5,
    outputTokens: 7,
    totalTokens: 12,
  });
  expect(row!.elapsedMs).toBeGreaterThanOrEqual(0);
  for (const hidden of ['private', plan.fingerprint, plan.endpoint!, scope.origin, scope.accountId])
    expect(JSON.stringify(row)).not.toContain(hidden);
  row!.success = 900;
  expect(usage.summary(scope)[0]!.success).toBe(2);
  const late = usage.begin(scope, plan);
  usage.clear(scope);
  expect(late('success')).toBe(false);
  expect(usage.summary(scope)).toEqual([]);
});
it('fails closed across hosts, accounts, apps, zones and credential-bearing origins', async () => {
  const { plan } = await setup();
  const usage = new LocalModelUsage(scope);
  for (const change of [
    { appId: 'example.other' },
    { origin: 'https://other.example' },
    { accountId: id() },
    { zoneId: id() },
  ]) {
    const other = { ...scope, ...change };
    expect(() => usage.begin(other, plan)).toThrow('usage_scope_changed');
    expect(() => usage.summary(other)).toThrow('usage_scope_changed');
    expect(() => usage.clear(other)).toThrow('usage_scope_changed');
  }
  expect(() => new LocalModelUsage({ ...scope, origin: 'https://secret@cloud.example' })).toThrow(
    'invalid_usage_scope',
  );
  expect(() => usage.begin(scope, { ...plan, requiresApproval: false })).toThrow(
    'invalid_inference_plan',
  );
});
