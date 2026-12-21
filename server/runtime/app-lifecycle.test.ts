import { mkdtemp, writeFile, readFile, rm, readdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from 'vite-plus/test';
import { planAppLifecycle } from '@tupa/sdk';
import { lifecycle } from './app-lifecycle';

const appId = 'example.calendar';
const event = {
  kind: 'evidence',
  policy: { kind: 'event.time', recordTypes: ['tupa.event', 'tupa.booking'] },
  allowMcp: false,
};
const activity = { kind: 'projection', purpose: 'finance.activity.v1' };
const previous = {
  metadata: { version: 1, appId, release: '1.9.2', api: { min: 1, max: 1 } },
  manifest: {
    version: 1,
    appId,
    recordTypes: ['tupa.task', 'tupa.event'],
    requests: [event, activity],
  },
};

test('identifies precise new access and separately removed fields and requested MCP transport', () => {
  const next = {
    metadata: { ...previous.metadata, release: '1.10.0' },
    manifest: {
      ...previous.manifest,
      recordTypes: ['tupa.event'],
      requests: [
        { ...event, policy: { ...event.policy, recordTypes: ['tupa.event'] }, allowMcp: true },
      ],
    },
  };
  const report = planAppLifecycle(previous, next);
  expect(report.action).toBe('upgrade');
  expect(report.access.added).toEqual([
    { kind: 'evidence', field: 'event.time', recordType: 'tupa.event', via: 'mcp' },
  ]);
  expect(report.access.removed).toEqual([
    { kind: 'evidence', field: 'event.time', recordType: 'tupa.booking', via: 'direct' },
    activity,
  ]);
  expect(report.recordTypes.removed).toEqual(['tupa.task']);
  expect(report.review).toEqual({
    consent: true,
    existingGrants: true,
    localData: true,
    schemas: true,
  });
  expect(planAppLifecycle(next, previous).action).toBe('downgrade');
  expect(planAppLifecycle(null, next).action).toBe('install');
  expect(planAppLifecycle(next, null)).toMatchObject({
    action: 'remove',
    review: { existingGrants: true, localData: true },
  });
});

test('ignores order, blocks version reuse and unsupported APIs, and rejects publisher hooks', () => {
  const reorder = {
    ...previous,
    manifest: {
      ...previous.manifest,
      recordTypes: [...previous.manifest.recordTypes].reverse(),
      requests: [
        activity,
        { ...event, policy: { ...event.policy, recordTypes: ['tupa.booking', 'tupa.event'] } },
      ],
    },
  };
  expect(planAppLifecycle(previous, reorder)).toMatchObject({
    status: 'unchanged',
    access: { added: [], removed: [] },
  });
  const widened = { ...previous, manifest: { ...previous.manifest, recordTypes: ['tupa.email'] } };
  expect(planAppLifecycle(previous, widened).blocked).toEqual(['release_reused']);
  const incompatible = { ...previous, metadata: { ...previous.metadata, api: { min: 2, max: 3 } } };
  expect(planAppLifecycle(null, incompatible).blocked).toEqual(['incompatible_api']);
  expect(planAppLifecycle(incompatible, null).blocked).toEqual([]);
  for (const change of [
    { release: '1.1' },
    { release: '01.0.1' },
    { api: { min: 2, max: 1 } },
    { url: 'https://example.test/app' },
    { entrypoint: 'script' },
    { appId: 'other.app' },
  ]) {
    expect(() =>
      planAppLifecycle(previous, { ...previous, metadata: { ...previous.metadata, ...change } }),
    ).toThrow('invalid_app_release');
  }
  expect(() =>
    planAppLifecycle(previous, {
      metadata: { ...previous.metadata, appId: 'other.app' },
      manifest: { ...previous.manifest, appId: 'other.app' },
    }),
  ).toThrow('app_id_mismatch');
});

test('reads local declarations only and never executes scripts or mutates the candidate', async () => {
  const root = await mkdtemp(join(tmpdir(), 'app-plan-'));
  try {
    const path = join(root, 'release.json');
    const bytes = JSON.stringify(previous.metadata);
    await writeFile(path, bytes);
    await writeFile(join(root, 'manifest.json'), JSON.stringify(previous.manifest));
    await writeFile(join(root, 'install.js'), 'throw Error("never execute")');
    const files = await readdir(root);
    expect((await lifecycle(['install', root])).action).toBe('install');
    expect((await lifecycle(['compare', root, root])).status).toBe('unchanged');
    expect((await lifecycle(['remove', root])).action).toBe('remove');
    expect(await readFile(path, 'utf8')).toBe(bytes);
    expect(await readdir(root)).toEqual(files);
    await rm(path);
    await symlink(join(root, 'manifest.json'), path);
    await expect(lifecycle(['install', root])).rejects.toThrow('invalid_input');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
