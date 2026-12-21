import { setTimeout as wait } from 'node:timers/promises';
import { CloudError } from '@tupa/sdk';
import type { ConnectorReport } from '@tupa/sdk/connector';

export function scanInterval(args: string[]) {
  if (args.length === 0) return;
  if (args.length !== 2 || args[0] !== '--watch' || !/^[1-9]\d{0,4}$/.test(args[1]!))
    throw Error('invalid_interval');
  const seconds = Number(args[1]);
  if (seconds < 10 || seconds > 86400) throw Error('invalid_interval');
  return seconds * 1000;
}

export async function scanSource(
  run: () => Promise<ConnectorReport>,
  interval: number | undefined,
  signal: AbortSignal,
  report: (summary: Record<string, number | boolean>) => void,
  sleep = async (ms: number) => {
    await wait(ms, undefined, { signal });
  },
) {
  let failures = 0;
  while (!signal.aborted) {
    let delay = interval;
    try {
      const { conflicts, ...result } = await run();
      report({ ...result, conflicts: conflicts.length });
      if (!interval) return conflicts.length ? 2 : 0;
      failures = 0;
    } catch (error) {
      if (signal.aborted) break;
      const temporary =
        error instanceof CloudError
          ? error.status >= 500 || [408, 429].includes(error.status)
          : error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError');
      if (!interval || !temporary || failures >= 5) throw error;
      delay = Math.max(interval, Math.min(300000, interval * 2 ** ++failures));
      report({ retry: failures, retryInMs: delay });
    }
    if (delay && !signal.aborted) {
      try {
        await sleep(delay);
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    }
  }
  return 0;
}
