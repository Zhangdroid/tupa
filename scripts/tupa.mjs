import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const commands = new Map([
  ['setup', './start.mjs'],
  ['recovery', './recovery.mjs'],
  ['backups', './ops/backups.mjs'],
  ['vault', './vault.mjs'],
  ['app', '../dist/app-kit.mjs'],
  ['connect', '../dist/connect.mjs'],
  ['archive', './archive.mjs'],
]);
const [command, ...args] = process.argv.slice(2);
if (['doctor', 'rehearse', 'storage', 'monitor', 'update-check'].includes(command)) {
  try {
    if (command === 'monitor' || command === 'update-check') {
      const probe =
        command === 'monitor'
          ? (await import('./ops/monitor.mjs')).monitor
          : (await import('./ops/update-check.mjs')).updateCheck;
      const result = await probe(args);
      console.log(JSON.stringify(result));
      if (!result.ok) process.exitCode = 1;
    } else if (command === 'storage') {
      const { storageCommand } = await import('./ops/storage-report.mjs');
      await storageCommand(args);
    } else if (command === 'doctor') {
      const { doctor } = await import('./ops/doctor.mjs');
      await doctor(args);
    } else {
      const { rehearse } = await import('./ops/rehearse.mjs');
      await rehearse(args);
    }
  } catch {
    console.log(JSON.stringify({ version: 1, ok: false, error: 'invalid_arguments_or_runtime' }));
    process.exitCode = 2;
  }
} else if (commands.has(command)) {
  const path = fileURLToPath(new URL(commands.get(command), import.meta.url));
  const result = spawnSync(process.execPath, [path, ...args], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} else {
  console.log(
    'Usage: node scripts/tupa.mjs setup|archive|recovery|vault|backups|connect|app ...\n' +
      '       node scripts/tupa.mjs rehearse (--data DIR | --archive DIR) [--check]\n' +
      '       node scripts/tupa.mjs rehearse --data STOPPED_LOCAL_DIRECTORY --rollback-archive DIRECTORY\n' +
      '       node scripts/tupa.mjs rehearse (--latest-archive DIR | --vault-latest) --max-age-hours N\n' +
      '       node scripts/tupa.mjs storage --archive ARCHIVE (--inventory JSON | --verify-s3)\n' +
      '       node scripts/tupa.mjs storage --data STOPPED_LOCAL_DIRECTORY\n' +
      '       node scripts/tupa.mjs update-check --installed FULL_COMMIT [--archive DIRECTORY]\n' +
      '       node scripts/tupa.mjs monitor [--origin URL] [--volume DIR --min-free-mib N] [--latest-archive DIR --max-age-hours N] [--data STOPPED_LOCAL_DIRECTORY [--max-pending N]]\n' +
      '       node scripts/tupa.mjs doctor [--agent] [--config FILE] [--data STOPPED_LOCAL_DIRECTORY] [--archive DIRECTORY] [--origin URL] [--json]',
  );
  if (command && command !== '--help') process.exitCode = 2;
}
