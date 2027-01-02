// A trusted host runs this command. The server can only enqueue predefined actions.
import { execFile } from 'node:child_process';
import { lstat, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { parseEnv, promisify } from 'node:util';
import { claim, configure, exclusive, finish, report } from '../../server/runtime/backup-state.ts';
import { contains, credentials, parsePlan } from '../../server/runtime/backup-plan.ts';
import { repository } from './vault-repository.mjs';
import { backup, repair, restore, verify } from './recovery-core.mjs';
import { backupRemote } from './recovery-store.mjs';
import { backupD1 } from './recovery-d1.mjs';
import { rehearsalReport } from './rehearse.mjs';

process.umask(0o077);
const env = process.env;
const status = env.TUPA_RECOVERY_STATUS;
const planFile = env.TUPA_BACKUP_PLAN;
const execute = promisify(execFile);
function ensure(condition) {
  if (!condition) throw Error('invalid_configuration');
}

async function privateFile(path) {
  ensure(path && isAbsolute(path));
  const st = await lstat(path);
  ensure(
    st.isFile() &&
      st.nlink === 1 &&
      st.size > 0 &&
      st.size <= 1024 * 1024 &&
      (process.platform === 'win32' || !(st.mode & 0o077)),
  );
  return readFile(path, 'utf8');
}

// Source credentials, the agent's environment and other targets never reach restic.
async function open(t, source, uploadKiB = 0) {
  const clean = {
    PATH: env.PATH,
    HOME: env.HOME,
    TMPDIR: tmpdir(),
    RESTIC_REPOSITORY: t.location,
    RESTIC_PASSWORD_FILE: t.passwordFile,
  };
  if (t.kind !== 'local') {
    Object.assign(clean, credentials.parse(parseEnv(await privateFile(t.credentialsFile))), {
      AWS_DEFAULT_REGION: t.kind === 'r2' ? 'auto' : t.region,
      AWS_REGION: t.kind === 'r2' ? 'auto' : t.region,
    });
  }
  return repository(clean, source, uploadKiB);
}

async function capture(plan, archive, managed) {
  if (plan.source === 'd1') {
    ensure(!managed && env.TUPA_D1_STOPPED === '1');
    return backupD1(env.TUPA_D1_DATABASE_ID, archive);
  }
  const save = plan.source === 'local' ? backup : backupRemote;
  if (!managed) {
    ensure(env.TUPA_BACKUP_STOPPED === '1');
    return save(env.TUPA_DATA, archive);
  }
  // Only the operator's explicit flag enables control of this fixed user unit.
  const service = async (...args) =>
    (await execute('systemctl', ['--user', ...args])).stdout.trim();
  const state = () => service('show', 'tupa.service', '-p', 'ActiveState', '--value');
  const before = await state();
  ensure(before === 'active' || before === 'inactive');
  // Defer ordinary termination while the service is down. Never restart a stopped unit.
  const signals = ['SIGINT', 'SIGHUP', 'SIGTERM'];
  let interrupted = false;
  const defer = () => {
    interrupted = true;
  };
  for (const name of signals) process.on(name, defer);
  try {
    if (before === 'active') await service('stop', 'tupa.service');
    ensure((await state()) === 'inactive');
    ensure(!interrupted);
    const result = await save(env.TUPA_DATA, archive);
    ensure(!interrupted);
    return result;
  } finally {
    try {
      if (before === 'active') await service('start', 'tupa.service');
    } finally {
      for (const name of signals) process.off(name, defer);
    }
  }
}

async function scratch(work) {
  const root = await mkdtemp(join(tmpdir(), 'tupa-backups-'));
  try {
    return await work(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function run(plan, operation, id, managed, source) {
  const jobs = claim(status, plan.targets, operation, id);
  if (!jobs.length) return { ok: true, results: [] };
  const targets = new Map(plan.targets.map((t) => [t.id, t]));
  return scratch(async (root) => {
    const archive = join(root, 'archive');
    let captured = false;
    if (jobs.some((j) => j.job === 'backup')) {
      try {
        await capture(plan, archive, managed);
        captured = true;
      } catch {
        /* Publish a failed attempt to each waiting destination. */
      }
    }
    const results = [];
    const worker = async () => {
      while (jobs.length) {
        const { id, job, policy, snapshot, repositoryId, drillAfter } = jobs.shift();
        let current = job;
        let problem = 'destination';
        let saved;
        try {
          if (job === 'backup' && !captured) {
            problem = 'source';
            throw Error();
          }
          const repo = await open(targets.get(id), source, policy.uploadKiB);
          ensure((await repo.check()) === repositoryId);
          if (job !== 'check')
            await scratch(async (dir) => {
              const key = job === 'backup' ? await repo.save(archive) : snapshot;
              problem = 'verification';
              const copy = await repo.extract(dir, key, job === 'backup' ? archive : undefined);
              if (job === 'backup') {
                saved = { snapshot: key, ...(await verify(copy)) };
                if (!drillAfter) return;
                finish(status, id, job, null, saved, true);
                current = 'drill';
                results.push({ id, job, problem: null, ...saved });
                saved = undefined;
              }
              problem = 'rehearsal';
              ensure((await rehearsalReport(['--archive', copy])).ok);
            });
          problem = null;
        } catch {
          /* Never copy subprocess output into an administrator report. */
        }
        finish(status, id, current, problem, saved);
        results.push({ id, job: current, problem, ...saved });
      }
    };
    // Wait for both workers even if a state write fails. Neither may lose its input mid-transfer.
    const workers = await Promise.allSettled([worker(), worker()]);
    const failed = workers.find((w) => w.status === 'rejected');
    if (failed) throw failed.reason;
    return { ok: results.every((r) => !r.problem), results };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const managed = args.at(-1) === '--systemd-user';
  if (managed) args.pop();
  const [action, id, key, destination] = args;
  ensure(args.length <= 4 && (!managed || action === 'tick' || action === 'backup'));
  if (action === 'status' && args.length === 1) return report(status, false);
  const plan = parsePlan(JSON.parse(await privateFile(planFile)), env);
  const t = plan.targets.find((t) => t.id === id);
  // A disaster recovery host need not have the original database, server or status directory.
  if (action === 'list' || action === 'restore' || action === 'repair') {
    ensure(
      t && (action === 'list' ? args.length === 2 : args.length === 4 && isAbsolute(destination)),
    );
    const source = action === 'repair' ? env.TUPA_DATA : undefined;
    if (action === 'repair') {
      ensure(
        plan.source === 'local' &&
          source &&
          isAbsolute(source) &&
          env.TUPA_BACKUP_STOPPED === '1' &&
          (!env.TUPA_OBJECTS || env.TUPA_OBJECTS === 'default'),
      );
    }
    const repo = await open(t, source);
    if (action === 'list') return { items: await repo.snapshots(tmpdir()) };
    for (const root of [
      status,
      env.TUPA_DATA,
      ...plan.targets.filter((t) => t.kind === 'local').map((t) => t.directory),
    ]) {
      if (root)
        ensure(!contains(await realpath(root).catch(() => resolve(root)), resolve(destination)));
    }
    return scratch(async (dir) => {
      const archive = await repo.extract(dir, key);
      return source ? repair(source, destination, archive) : restore(archive, destination);
    });
  }
  const source = plan.source === 'd1' ? undefined : env.TUPA_DATA;
  if (plan.source !== 'd1') {
    ensure(source && isAbsolute(source));
    ensure(
      plan.source === 's3'
        ? ['s3', 'b2', 'ovh'].includes(env.TUPA_OBJECTS)
        : !env.TUPA_OBJECTS || env.TUPA_OBJECTS === 'default',
    );
  }
  const privatePaths = [
    planFile,
    ...plan.targets.flatMap((t) => [t.passwordFile, t.credentialsFile].filter(Boolean)),
  ];
  ensure(status && isAbsolute(status));
  const roots = [
    await realpath(status),
    ...(source ? [await realpath(source).catch(() => resolve(source))] : []),
  ];
  const temp = await realpath(tmpdir());
  for (const t of plan.targets) {
    if (t.kind === 'local') {
      const path = await realpath(t.directory).catch(() => resolve(t.directory));
      roots.push(path);
    } else ensure(t.bucket !== env.TUPA_S3_BUCKET);
  }
  // Reject overlaps before reading any source bytes, including passwords in a different target.
  for (const path of privatePaths) {
    const file = await realpath(path).catch(() => resolve(path));
    ensure(roots.every((root) => !contains(root, file)));
  }
  for (const root of roots)
    ensure(!contains(root, temp) && roots.filter((other) => contains(root, other)).length === 1);
  return exclusive(status, async () => {
    if (action === 'init' && args.length === 2 && t) {
      await (await open(t, source)).init();
      return { ok: true, id };
    }
    if (action === 'configure' && args.length === 1) {
      const destinations = [];
      for (const t of plan.targets) {
        const repositoryId = await (await open(t, source)).check();
        ensure(!destinations.some((d) => d.repositoryId === repositoryId));
        const { id, kind, policy, binding } = t;
        destinations.push({ id, kind, policy, binding, repositoryId });
      }
      configure(status, destinations);
      return report(status, false);
    }
    ensure(['backup', 'check', 'drill', 'tick'].includes(action) && args.length <= 2 && (!id || t));
    return run(plan, action, id, managed, source);
  });
}

try {
  const result = await main();
  console.log(JSON.stringify(result));
  if (result.ok === false) process.exitCode = 1;
} catch (error) {
  const code = [
    'invalid_configuration',
    'plan_changed',
    'invalid_target',
    'duplicate_destination',
    'not_configured',
    'no_damaged_objects',
    'repair_source_incomplete',
    'archive_mismatch',
    'archive_changed',
    'unsafe_status',
    'restic_failed',
  ].includes(error.message)
    ? error.message
    : 'check_plan_and_storage';
  console.error(JSON.stringify({ ok: false, error: code }));
  process.exitCode = 1;
}
