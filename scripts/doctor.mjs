import { parseArgs } from 'node:util';
import { verify } from './recovery-core.mjs';
import { inspectInstallationStorage } from './storage-report.mjs';
import { objectPlan } from '../server/storage/config.ts';
import { environment } from '../server/runtime/environment.ts';

const reasons = new Set([
  'unclean_database',
  'unsafe_directory',
  'nested_destination',
  'missing_database',
  'unsafe_entry',
  'source_changed',
  'database_corrupt',
  'broken_foreign_key',
  'unknown_database',
  'incompatible_migrations',
  'missing_table',
  'missing_or_corrupt_object',
  'archive_mismatch',
  'unexpected_sidecar',
  'unexpected_archive_entry',
]);
async function live(origin) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
  )
    throw Error('origin');
  const response = await fetch(new URL('/health', url), {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error('health');
  const reader = response.body?.getReader();
  if (!reader) throw Error('empty');
  let text = '';
  try {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > 4096) throw Error('oversize');
    }
  } finally {
    await reader.cancel();
  }
  const data = JSON.parse(text);
  if (data.service !== 'tupa-cloud' || data.version !== 1) throw Error('unknown');
  return { protocol: 1 };
}

export async function doctor(args) {
  const { values } = parseArgs({
    args,
    options: {
      data: { type: 'string' },
      archive: { type: 'string' },
      origin: { type: 'string' },
      config: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  if (![values.data, values.archive, values.origin, values.config].some(Boolean))
    throw Error('missing_target');
  const checks = [];
  async function check(name, verifyStatus) {
    try {
      const info = await verifyStatus();
      if (info.storage?.missing || info.storage?.corrupt) {
        checks.push({ name, status: 'error', ...info, issues: ['missing_or_corrupt_object'] });
        return;
      }
      const issues = [];
      if (info.storage?.untracked) issues.push('untracked_objects');
      if (info.pendingMigrations) issues.push('pending_migrations');
      if (info.jobs?.failed) issues.push('failed_background_jobs');
      if (info.queue?.failed) issues.push('failed_memory_jobs');
      checks.push({ name, status: issues.length ? 'attention' : 'ok', ...info, issues });
    } catch (e) {
      checks.push({
        name,
        status: 'error',
        issues: [reasons.has(e.message) ? e.message : name + '_unavailable'],
      });
    }
  }
  if (values.config)
    await check('configuration', async () => {
      const { lstat } = await import('node:fs/promises');
      if (!(await lstat(values.config)).isFile()) throw Error('invalid_config');
      const env = environment(values.config, {});
      const plan = objectPlan(env);
      if (plan.missing.length || env.TUPA_EXTENSION) throw Error('unverified_config');
      return { objects: plan.driver === 's3' ? 's3' : 'local' };
    });
  if (values.data) await check('installation', () => inspectInstallationStorage(values.data));
  if (values.archive) await check('archive', () => verify(values.archive));
  if (values.origin) await check('health', () => live(values.origin));
  const ok = checks.every((check) => check.status === 'ok');
  console.log(JSON.stringify({ version: 1, ok, checks }));
  if (!ok) process.exitCode = 1;
}
