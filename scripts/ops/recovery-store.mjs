import { backup, restoreRemote } from './recovery-core.mjs';

async function storage(createOnly = true) {
  const module = new URL('../../dist/recovery-s3.mjs', import.meta.url);
  const { s3 } = await import(module.href);
  return s3(process.env, globalThis.fetch, createOnly).storage;
}

export async function backupRemote(source, destination) {
  return backup(source, destination, await storage());
}
export async function restoreObjects(archive, destination) {
  return restoreRemote(archive, destination, await storage());
}

export async function migrateB2(archive, destination) {
  if (process.env.TUPA_OBJECTS !== 'b2') throw Error('b2_destination_required');
  return restoreRemote(archive, destination, await storage(false), true);
}
