import { backup, restoreRemote } from './recovery-core.mjs';

async function storage() {
  const module = new URL('../../dist/recovery-s3.mjs', import.meta.url);
  const { s3 } = await import(module.href);
  return s3(process.env, globalThis.fetch, true).storage;
}

export async function backupRemote(source, destination) {
  return backup(source, destination, await storage());
}
export async function restoreObjects(archive, destination) {
  return restoreRemote(archive, destination, await storage());
}
