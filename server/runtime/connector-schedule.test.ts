import { it, expect } from 'vite-plus/test';
import { CloudError } from '@tupa/sdk';
import { scanInterval, scanSource } from './connector-schedule';

const report = {
  created: 1,
  updated: 0,
  stale: 0,
  unchanged: 0,
  conflicts: [{ reason: 'edited' as const, source: 'private' }],
};

it('validates scan intervals and never prints private conflict details', async () => {
  expect(scanInterval([])).toBeUndefined();
  expect(scanInterval(['--watch', '60'])).toBe(60000);
  for (const bad of ['1', '-1', '0', 'NaN', '86401', '1e3'])
    expect(() => scanInterval(['--watch', bad])).toThrow('invalid_interval');
  const messages: unknown[] = [];
  const result = await scanSource(
    async () => report,
    undefined,
    new AbortController().signal,
    (r) => messages.push(r),
  );
  expect(result).toBe(2);
  expect(messages).toEqual([{ created: 1, updated: 0, stale: 0, unchanged: 0, conflicts: 1 }]);
});
it('backs off, resets after recovery, and stops on permission loss', async () => {
  const delays: number[] = [];
  let n = 0;
  const statuses = [429, 503, 200, 500, 401];
  await expect(
    scanSource(
      async () => {
        const status = statuses[n++]!;
        if (status !== 200) throw new CloudError(status, 'failed');
        return report;
      },
      10000,
      new AbortController().signal,
      () => {},
      async (ms) => {
        delays.push(ms);
      },
    ),
  ).rejects.toMatchObject({ status: 401 });
  expect(delays).toEqual([20000, 40000, 10000, 20000]);
});
it('allows a clean stop during the interval and bounds transient failure retries', async () => {
  const signal = new AbortController();
  let n = 0;
  await scanSource(
    async () => {
      n++;
      return report;
    },
    10000,
    signal.signal,
    () => {},
    async () => signal.abort(),
  );
  expect(n).toBe(1);
  let retries = 0;
  await expect(
    scanSource(
      async () => {
        throw new TypeError('offline');
      },
      10000,
      new AbortController().signal,
      () => retries++,
      async () => {},
    ),
  ).rejects.toThrow('offline');
  expect(retries).toBe(5);
});
