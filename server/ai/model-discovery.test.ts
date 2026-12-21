import { it, expect, vi } from 'vite-plus/test';
import { compatibleModels, checkModelSelection, LocalModelUsage } from '@tupa/sdk/models';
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
  return { catalog, plan, execute, fetch };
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
