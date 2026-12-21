import { planAppLifecycle } from '@tupa/schemas/app-lifecycle';
import { read } from './app-upgrade';

async function release(folder: string) {
  return {
    manifest: await read(folder, 'manifest.json'),
    metadata: await read(folder, 'release.json'),
  };
}

export async function lifecycle(args: string[]) {
  const [mode, folder, candidate] = args;
  if (!folder || args.length > 3) throw Error('invalid_options');
  if (mode === 'install' && args.length === 2) return planAppLifecycle(null, await release(folder));
  if (mode === 'remove' && args.length === 2) return planAppLifecycle(await release(folder), null);
  if (mode === 'compare' && candidate)
    return planAppLifecycle(await release(folder), await release(candidate));
  throw Error('invalid_options');
}
