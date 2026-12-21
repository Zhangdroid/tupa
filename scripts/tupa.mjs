import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const commands = new Map([
  ['setup', './start.mjs'],
  ['recovery', './recovery.mjs'],
  ['vault', './vault.mjs'],
  ['connect', '../dist/connect.mjs'],
  ['archive', './archive.mjs'],
]);
const [command, ...args] = process.argv.slice(2);
if (command === 'doctor') {
  try {
    const { doctor } = await import('./doctor.mjs');
    await doctor(args);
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
    'Usage: node scripts/tupa.mjs setup|archive|recovery|vault|connect ...\n' +
      '       node scripts/tupa.mjs doctor [--config FILE] [--data STOPPED_LOCAL_DIRECTORY] [--archive DIRECTORY] [--origin URL] [--json]',
  );
  if (command && command !== '--help') process.exitCode = 2;
}
