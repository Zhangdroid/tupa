/// <reference types="node" />
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, type FileHandle } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { assetManifest, assetPartSize, type AssetReader } from '../asset-manifest';

async function slice(file: FileHandle, start: number, end: number) {
  const bytes = new Uint8Array(end - start);
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, start + offset);
    if (!bytesRead) throw Error('asset_changed');
    offset += bytesRead;
  }
  return bytes.buffer;
}

/** Restrict reads to regular files with a single link in one trusted private directory. */
export function nodeAssetFiles(directory: string) {
  const root = resolve(directory);
  async function withFile<T>(ref: string, work: (file: FileHandle, size: number) => Promise<T>) {
    if (
      typeof ref !== 'string' ||
      !/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,254}$/.test(ref) ||
      !(await lstat(root)).isDirectory()
    )
      throw Error('invalid_asset_reference');
    const path = join(root, ref);
    const before = await lstat(path);
    if (!before.isFile() || before.nlink !== 1 || before.size > 128 * 1024 ** 3)
      throw Error('invalid_asset_file');
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const info = await file.stat();
      if (
        !info.isFile() ||
        info.dev !== before.dev ||
        info.ino !== before.ino ||
        info.nlink !== 1 ||
        info.size !== before.size
      )
        throw Error('asset_changed');
      const result = await work(file, info.size);
      const after = await file.stat();
      if (
        info.size !== after.size ||
        info.mtimeMs !== after.mtimeMs ||
        info.ctimeMs !== after.ctimeMs
      )
        throw Error('asset_changed');
      return result;
    } finally {
      await file.close();
    }
  }
  const read: AssetReader = ({ ref, size }, start, end, signal) =>
    withFile(ref, async (file, length) => {
      signal?.throwIfAborted();
      if (length !== size || start < 0 || end > size || end - start > assetPartSize)
        throw Error('asset_changed');
      return slice(file, start, end);
    });
  return {
    read,
    prepare(ref: string, signal?: AbortSignal) {
      return withFile(ref, async (file, size) => {
        signal?.throwIfAborted();
        const digest = createHash('sha256');
        const parts: string[] = [];
        for (let start = 0; start < size; start += assetPartSize) {
          const bytes = new Uint8Array(
            await slice(file, start, Math.min(size, start + assetPartSize)),
          );
          signal?.throwIfAborted();
          digest.update(bytes);
          parts.push(createHash('sha256').update(bytes).digest('hex'));
        }
        return assetManifest({ ref, hash: digest.digest('hex'), size, parts });
      });
    },
  };
}
