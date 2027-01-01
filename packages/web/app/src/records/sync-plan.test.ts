import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { syncPlan } from './generated/sync';
import cases from '../../../../shared/sync-core/cases.json';

describe('shared sync plan', () => {
  it('ships the same policy on every client', () => {
    const build = fileURLToPath(new URL('../../../../shared/sync-core/build.ts', import.meta.url));
    execFileSync(process.execPath, [build, '--check']);
  });
  for (const [
    name,
    shared,
    listed,
    complete,
    viewer,
    pending,
    retry,
    cursor,
    latest,
    expected,
  ] of cases) {
    it(String(name), () => {
      expect(
        syncPlan({
          shared: Boolean(shared),
          listed: Boolean(listed),
          complete: Boolean(complete),
          viewer: Boolean(viewer),
          pending: Boolean(pending),
          retry: Boolean(retry),
          cursor: Number(cursor),
          latest: latest === null ? undefined : Number(latest),
        }),
      ).toBe(expected);
    });
  }
});
