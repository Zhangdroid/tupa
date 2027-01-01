import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repository } from './vault-repository.mjs';
import { backup, restore, verify } from './recovery-core.mjs';
import { backupD1 } from './recovery-d1.mjs';
import { backupRemote, restoreObjects } from './recovery-store.mjs';

function requireValue(ok, code) {
  if (!ok) throw Error(code);
}
async function run(root, operation, source, destination) {
  const archive = join(root, 'archive');
  const saving = new Map([
    ['save', backup],
    ['save-s3', backupRemote],
    ['save-d1', backupD1],
  ]).get(operation);
  const restoring = operation === 'restore' || operation === 'restore-s3';
  requireValue(
    (saving || restoring || operation === 'verify' || operation === 'list') &&
      (operation === 'list' ? source === undefined : !!source) &&
      (restoring ? !!destination : destination === undefined),
    'invalid_arguments',
  );
  const repo = await repository(process.env, saving && saving !== backupD1 ? source : undefined);
  if (operation === 'list') return { items: await repo.snapshots(root) };
  if (saving) await saving(source, archive);
  const snapshot = saving ? await repo.save(archive) : source;
  const copy = await repo.extract(root, snapshot, saving ? archive : undefined);
  const result = restoring
    ? await (operation === 'restore' ? restore : restoreObjects)(copy, destination)
    : await verify(copy);
  return { snapshot, ...result };
}

try {
  process.umask(0o077);
  requireValue(process.argv.length <= 5, 'invalid_arguments');
  const root = await mkdtemp(join(tmpdir(), 'tupa-vault-'));
  try {
    const result = await run(root, ...process.argv.slice(2));
    console.log(JSON.stringify(result));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
} catch (error) {
  const reason = /^[a-z_]+$/.test(error.message) ? error.message : 'check_configuration_and_data';
  console.error('Vault failed (' + reason + '). See docs/operate/recovery.md.');
  process.exitCode = 1;
}
