import type { Storage } from '../../server/storage/contracts';
interface Summary {
  files: number;
  bytes: number;
}
export function backup(
  source: string,
  destination: string,
  storage?: Pick<Storage, 'get'>,
): Promise<Summary>;
export function verify(archive: string): Promise<Summary>;
export function restore(archive: string, destination: string): Promise<Summary>;
export function upgrade(source: string, destination: string, migrations?: string): Promise<Summary>;
export function restoreRemote(
  archive: string,
  destination: string,
  storage: Pick<Storage, 'get' | 'put'>,
): Promise<Summary>;
