import { TupaClient } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const upload = async (client: TupaClient, words: string) =>
  client.upload(await digest(words), new TextEncoder().encode(words).buffer);
const outcome = (work: Promise<unknown>) =>
  work.then(
    () => 'kept',
    (error: unknown) => (error as Error).message,
  );

async function server(room: number) {
  const made = await fixture();
  const { client: owner, platform, transport } = made;
  const guest = new TupaClient(platform.origin, undefined, transport);
  await guest.register('guest@example.test', 'only a disposable fixture');
  await platform.db.run('UPDATE users SET quota=4');
  /** The storage holds this much for everyone together. */
  const hold = (limit: () => Promise<number>) => Object.assign(platform, { fileLimit: limit });
  hold(async () => room);
  return { ...made, owner, guest, hold };
}

it('lets whoever runs the server use what the storage has, and nobody else', async () => {
  const { owner, guest } = await server(20);
  expect(await outcome(upload(guest, '12345'))).toBe('quota_exceeded');
  expect(await outcome(upload(guest, '1234'))).toBe('kept');
  // What others keep takes room too.
  expect((await owner.storage()).account).toEqual({ used: 0, quota: 16 });
  expect((await owner.inventory()).quota).toBe(16);
  expect((await guest.inventory()).quota).toBe(4);
  expect(await outcome(upload(owner, 'a letter, long'))).toBe('kept');
  expect(await outcome(upload(owner, 'one'))).toBe('quota_exceeded');
  expect(await outcome(upload(owner, 'to'))).toBe('kept');
});

it('leaves the room to the real server when it is a sandbox', async () => {
  const { owner, platform } = await server(20);
  Object.assign(platform, { sandbox: true });
  expect((await owner.storage()).account?.quota).toBe(4);
  expect(await outcome(upload(owner, '12345'))).toBe('quota_exceeded');
});

it('keeps the usual quota when the storage is full or gives no answer', async () => {
  const { owner, hold } = await server(0);
  expect((await owner.storage()).account?.quota).toBe(4);
  hold(() => Promise.reject(Error('no disk')));
  expect((await owner.storage()).account?.quota).toBe(4);
  expect(await outcome(upload(owner, '12345'))).toBe('quota_exceeded');
  expect(await outcome(upload(owner, '1234'))).toBe('kept');
});

it('reads the free space of its own disk, and leaves a quota that the operator chose alone', async () => {
  const { client, platform } = await fixture();
  const stored = 5;
  const more = (await platform.fileLimit!(stored + 1000)) - (await platform.fileLimit!(stored));
  // Something else may write to the disk in between.
  expect(Math.abs(more - 1000)).toBeLessThan(1e9);
  expect((await client.storage()).account!.quota).toBeGreaterThanOrEqual(1024 ** 3);
  const chosen = await fixture({ version: 1, policy: { initialQuotaBytes: 100 } });
  expect((await chosen.client.storage()).account?.quota).toBe(100);
});

it('uses the configured quota when a capacity adapter returns an invalid number or throws synchronously', async () => {
  const { owner, hold } = await server(20);
  for (const value of [NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    hold(async () => value);
    expect((await owner.storage()).account?.quota).toBe(4);
  }
  hold(() => {
    throw Error('unavailable');
  });
  expect(await outcome(upload(owner, '12345'))).toBe('quota_exceeded');
  expect(await outcome(upload(owner, '1234'))).toBe('kept');
});
