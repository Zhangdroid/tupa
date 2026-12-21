import { lstat, statfs } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { diagnose } from './doctor.mjs';
import { originUrl } from './doctor-agent.mjs';
import { latest, newestArchive } from './rehearse.mjs';

const option = { type: 'string' };
function threshold(text, scale = 1) {
  if (!/^(0|[1-9]\d*)$/.test(text) || !Number.isSafeInteger(Number(text) * scale))
    throw Error('invalid_threshold');
  return Number(text);
}

export async function monitor(args) {
  const { values: v, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      origin: option,
      data: option,
      'max-pending': option,
      'latest-archive': option,
      'max-age-hours': option,
      volume: option,
      'min-free-mib': option,
    },
  });
  const archives = v['latest-archive'];
  if (
    new Set(tokens.map((t) => t.name)).size !== tokens.length ||
    Object.values(v).includes('') ||
    ![v.origin, v.data, archives, v.volume].some(Boolean) ||
    Boolean(archives) !== Boolean(v['max-age-hours']) ||
    Boolean(v.volume) !== Boolean(v['min-free-mib']) ||
    (v['max-pending'] && !v.data)
  )
    throw Error('invalid_arguments');
  const age = archives && threshold(v['max-age-hours'], 3600000);
  if (age === 0) throw Error('invalid_age');
  const min = v.volume && threshold(v['min-free-mib'], 1048576);
  const max = v['max-pending'] && threshold(v['max-pending']);
  if (v.origin) originUrl(v.origin);

  const checks = [];
  function add(name, issues, metrics = {}) {
    checks.push({ name, ok: !issues.length, issues, metrics });
  }
  if (v.data || v.origin) {
    const result = await diagnose([
      ...(v.origin ? ['--origin', v.origin] : []),
      ...(v.data ? ['--data', v.data] : []),
    ]);
    if (result.error) throw Error('invalid_probe');
    for (const check of result.checks) {
      const issues = [...check.issues];
      const metrics = {};
      if (check.name === 'installation' && check.status !== 'error') {
        metrics.pending = (check.jobs?.pending ?? 0) + (check.queue?.pending ?? 0);
        metrics.failed = (check.jobs?.failed ?? 0) + (check.queue?.failed ?? 0);
        if (max !== undefined && metrics.pending > max) issues.push('backlog');
      }
      add(check.name, issues, metrics);
    }
  }
  if (archives) {
    try {
      if (!(await lstat(archives)).isDirectory()) throw Error('unsafe_directory');
      const { time } = latest(await newestArchive(archives), age);
      add('backup', [], { ageSeconds: Math.floor((Date.now() - time) / 1000) });
    } catch (error) {
      const known = [
        'unsafe_entry',
        'invalid_snapshot_time',
        'stale_snapshot',
        'ambiguous_snapshot',
        'no_snapshot',
      ];
      add('backup', [known.includes(error.message) ? error.message : 'backup_unavailable']);
    }
  }
  if (v.volume) {
    try {
      if (!(await lstat(v.volume)).isDirectory()) throw Error('unsafe_directory');
      const { bavail, bsize } = await statfs(v.volume, { bigint: true });
      const freeMiB = Number((bavail * bsize) / 1048576n);
      add('disk', freeMiB < min ? ['low_space'] : [], { freeMiB });
    } catch {
      add('disk', ['volume_unavailable']);
    }
  }
  return { version: 1, ok: checks.every((c) => c.ok), checks };
}
