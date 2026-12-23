import { spawnSync } from 'node:child_process';

/**
 * Which build this is, such as `2026-12-23 31e02bb6`, so a report of an error says where to look.
 * A container is built without the history. There the day has to do.
 */
export function version() {
  const { TUPA_VERSION } = process.env;
  if (TUPA_VERSION) return TUPA_VERSION;
  const { status, stdout } = spawnSync('git', ['log', '-1', '--format=%cs %h', '--abbrev=8'], {
    encoding: 'utf8',
  });
  return (status === 0 && stdout.trim()) || new Date().toISOString().slice(0, 10);
}
