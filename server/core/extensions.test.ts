import { it, expect, vi } from 'vite-plus/test';
import { z } from 'zod';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createCatalog } from '@tupa/schemas/catalog';
import { TupaClient } from '@tupa/sdk';
import { services } from './extensions';
import { localFiles, sqliteDatabase } from '../storage/local';
import { createApp } from '../api/app';
import { chatTask } from '../ai/contracts';
import { id, digest } from './platform';

it('runs a custom record, model and independent object store through real account routes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-ext-'));
  const data = new Map<string, ArrayBuffer>();
  const stock = vi.fn(() => {
    throw Error('unexpected default');
  });
  const close = vi.fn();
  const store = services(
    {
      TUPA_MODELS: JSON.stringify([
        { id: 'fixture', model: 'custom', version: 1, protocol: 'test', tasks: ['chat'] },
      ]),
    },
    {
      metadata: () =>
        sqliteDatabase(root, fileURLToPath(new URL('../storage/migrations', import.meta.url))),
      objects: stock,
    },
    {
      version: 1,
      records: { 'lab.reading': z.looseObject({ celsius: z.number() }) },
      models: [
        {
          id: 'test',
          transport: 'in-process',
          version: 1,
          tasks: [
            chatTask(async ({ messages }) => ({ text: messages[0]!.content, reason: 'stop' })),
          ],
        },
      ],
      objects: () => ({
        protocol: 'tupa.objects.v1',
        close,
        storage: {
          async get(key) {
            return data.get(key) ?? null;
          },
          async put(key, value) {
            data.set(key, value.slice(0));
          },
          async delete(key) {
            data.delete(key);
          },
        },
      }),
    },
  );
  try {
    const app = createApp({
      ...store,
      registration: 'open',
      passwordIterations: 100000,
      pepper: 'test-only',
    });
    const client = new TupaClient('https://example.test', undefined, async (input, init) =>
      app.request(input instanceof URL ? input.href : input, init),
    );
    await client.register('fixture@example.test', 'test-passphrase-example');
    const schema = await client.schema('lab.reading');
    expect(schema.payload).toHaveProperty('properties.celsius');
    expect((await client.schema('tupa.note')).payload).toHaveProperty('properties.title');
    const saved = await client.create('lab.reading', { celsius: 20, extra: 'ok' });
    expect(saved.payload.extra).toBe('ok');
    await expect(client.create('lab.reading', { celsius: 'hot' })).rejects.toThrow(
      'invalid_request',
    );
    await expect(
      client.push([{ id: saved.id, op: id(), patch: { celsius: 'bad' } }]),
    ).rejects.toThrow('invalid_request');
    expect((await client.get(saved.id)).payload.celsius).toBe(20);
    const token = client.credentials.accessToken;
    const restore = await app.request('/v1/restore', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ record: { ...saved, id: id(), payload: { invalid: true } } }),
    });
    expect(restore.status).toBe(400);
    const bytes = new TextEncoder().encode('opaque').buffer,
      hash = await digest(bytes);
    await client.upload(hash, bytes);
    expect(stock).not.toHaveBeenCalled();
    expect(data.size).toBe(1);
    expect(new Uint8Array(await client.download(hash))).toEqual(new Uint8Array(bytes));
    expect((await client.models()).items[0]?.id).toBe('fixture');
    const invocation = {
      version: 1 as const,
      model: 'fixture',
      task: 'chat',
      input: { messages: [{ role: 'user', content: 'hello' }], maxTokens: 10 },
    };
    const reviewed = await client.planInference(invocation);
    expect(reviewed.destination).toBe('in-process');
    expect(
      (await client.invoke({ ...invocation, expectedPlan: reviewed.fingerprint })).output,
    ).toEqual({ text: 'hello', reason: 'stop' });
    await client.logout();
    await client.register('other@example.test', 'other-passphrase-example');
    await expect(client.invoke(invocation)).rejects.toThrow('owner_required');
    await expect(client.download(hash)).rejects.toThrow();
  } finally {
    store.close();
    rmSync(root, { force: true, recursive: true });
  }
  expect(close).toHaveBeenCalledOnce();
}, 30000);
it('protects reserved schemas and rejects incompatible extensions at startup', () => {
  expect(() => createCatalog({ 'tupa.note': z.object({}) })).toThrow();
  const bad = () => {
    throw Error('should not execute');
  };
  expect(() => services({}, { metadata: bad, objects: bad }, { version: 2 as 1 })).toThrow(
    'unsupported_extension_version',
  );
});

it('isolates two installations with separate storage, accounts and inference policies', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-instances-'));
  const allow = vi.fn(async () => false);
  function instance(name: string, restricted = false) {
    const data = join(root, name);
    const store = services(
      {},
      {
        metadata: () =>
          sqliteDatabase(data, fileURLToPath(new URL('../storage/migrations', import.meta.url))),
        objects: () => localFiles(data),
      },
      {
        version: 1,
        ...(restricted ? { policy: { initialQuotaBytes: 2, authorizeTask: allow } } : {}),
        models: [
          {
            id: 'test',
            transport: 'in-process',
            version: 1,
            tasks: [chatTask(async () => ({ text: name, reason: 'stop' }))],
          },
        ],
        profiles: [{ id: 'model', model: 'test', protocol: 'test', version: 1, tasks: ['chat'] }],
      },
    );
    const app = createApp({
      ...store,
      registration: 'open',
      passwordIterations: 100000,
      pepper: name,
    });
    const client = new TupaClient('https://example.test', undefined, async (input, init) =>
      app.request(input instanceof URL ? input.href : input, init),
    );
    return { store, app, client };
  }
  const a = instance('a'),
    b = instance('b', true);
  try {
    for (const { client } of [a, b])
      await client.register('same@example.test', 'two separate installations');
    const saved = await a.client.create('tupa.note', { title: 'Private', content: 'Only A' });
    await expect(b.client.get(saved.id)).rejects.toThrow();
    const response = await b.app.request('/v1/records', {
      headers: { Authorization: 'Bearer ' + a.client.credentials.accessToken },
    });
    expect(response.status).toBe(401);
    // The administrator is held back by the storage only, unless the operator chose a quota.
    expect((await a.client.storage()).account?.quota).toBeGreaterThanOrEqual(1024 ** 3);
    expect((await b.client.storage()).account?.quota).toBe(2);
    const bytes = new Uint8Array([1, 2, 3]).buffer,
      hash = await digest(bytes);
    await a.client.upload(hash, bytes);
    await expect(b.client.upload(hash, bytes)).rejects.toThrow();
    const input = {
      version: 1 as const,
      model: 'model',
      task: 'chat',
      input: { messages: [{ role: 'user', content: 'private' }], maxTokens: 1 },
    };
    expect((await a.client.invoke(input)).output).toMatchObject({ text: 'a' });
    await expect(b.client.invoke(input)).rejects.toThrow('task_disabled');
    expect(allow.mock.calls).toEqual([[{ profile: 'model', task: 'chat', remote: false }]]);
  } finally {
    a.store.close();
    b.store.close();
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
