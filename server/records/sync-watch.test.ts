import { expect, test, vi } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { fixture } from '../runtime/test-installation';
import { guestListener } from '../sharing/guest-listener';
import type { Arg } from '../core/platform';
import { localHints } from './sync-watch';

test('coalesces fallback reads across devices and keeps notifications zone-local', async () => {
  vi.useFakeTimers();
  try {
    let reads = 0;
    let seq = 0;
    const hints = localHints(async () => {
      reads++;
      return seq;
    }, 100);
    const signal = new AbortController().signal;
    const devices = Array.from({ length: 6 }, () => hints.wait('zone', 0, 2000, signal));
    await vi.advanceTimersByTimeAsync(0);
    const initial = reads;
    hints.wake('elsewhere');
    await vi.advanceTimersByTimeAsync(99);
    expect(reads).toBe(initial);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(initial + 1);
    // Simulate a commit on another host with no local notification.
    seq = 9;
    await vi.advanceTimersByTimeAsync(100);
    expect(await Promise.all(devices)).toEqual(Array(6).fill(true));
    expect(reads).toBe(initial + 2);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a wake during the initial read cannot be lost', async () => {
  const initial = Promise.withResolvers<number>();
  let reads = 0;
  const hints = localHints(async () => (++reads === 1 ? initial.promise : 11), 10000);
  const result = hints.wait('zone', 10, 25000, new AbortController().signal);
  hints.wake('zone');
  initial.resolve(10);
  expect(await result).toBe(true);
  expect(reads).toBe(2);
});

test('disconnect releases timers and the next watch reads from its durable cursor', async () => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    let seq = 3;
    const hints = localHints(async () => seq);
    const pending = hints.wait('zone', seq, 15000, controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ status: 499 });
    expect(vi.getTimerCount()).toBe(0);
    seq = 7;
    expect(await hints.wait('zone', 3, 0, new AbortController().signal)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test('guest listener rechecks a temporary invitation expiring during a read', async () => {
  const { client, app, platform } = await fixture();
  const zone = await client.createZone('Guest');
  const invitation = await client.share(zone.id, 'Preview', 'view', true);
  const gate = guestListener(app);
  const { remote, contact } = await TupaClient.accept(
    invitation.link,
    'Reader',
    async (input, init) => gate.request(input instanceof URL ? input.toString() : input, init),
  );
  const path = '/v1/sync/watch?waitMs=0';
  const watch = (token: string) =>
    gate.request(path, {
      headers: { Authorization: 'Bearer ' + token, 'X-Zone-Id': zone.id },
    });
  expect((await watch(client.credentials.accessToken)).status).toBe(404);
  expect(await (await watch(remote.credentials.accessToken)).json()).toEqual({ changed: false });
  const all = platform.db.all.bind(platform.db);
  let expired = false;
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (!expired && sql.includes('max(seq)')) {
      expired = true;
      await platform.db.run('UPDATE grants SET expires=0 WHERE contact=?', contact);
    }
    return rows;
  };
  const denied = await watch(remote.credentials.accessToken);
  expect(expired).toBe(true);
  expect(denied.status).toBe(403);
  expect(await denied.text()).not.toContain('changed');
});

test('propagates an interrupted request and preserves the unread feed on reconnect', async () => {
  const { client, platform } = await fixture();
  const controller = new AbortController();
  const ready = Promise.withResolvers<void>();
  const all = platform.db.all.bind(platform.db);
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.includes('max(seq)')) ready.resolve();
    return rows;
  };
  const pending = client.watchSync(0, 15000, controller.signal);
  await ready.promise;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ status: 499 });
  await client.create('tupa.note', { title: 'After disconnect', content: 'Unread' });
  expect(await client.watchSync(0, 0)).toEqual({ changed: true });
  expect((await client.pull()).items[0]?.record.payload.title).toBe('After disconnect');
});

test('a revoked read token cannot receive a sync page prepared under its old scope', async () => {
  const {
    client,
    platform: { db },
    app,
    post,
  } = await fixture();
  const { zoneId } = await client.account();
  await client.create('tupa.note', { title: 'Unreleased page', content: 'Private' });
  const { token } = await post('me/tokens', { scope: 'read', zoneId });
  const all = db.all.bind(db);
  let revoked = false;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (!revoked && sql.includes('FROM changes') && rows.length) {
      revoked = true;
      await db.run("DELETE FROM sessions WHERE scope='read'");
    }
    return rows;
  };
  const result = await app.request('/v1/sync', { headers: { Authorization: 'Bearer ' + token } });
  expect(revoked).toBe(true);
  expect(result.status).toBe(401);
  expect(await result.text()).not.toContain('Unreleased page');
});
