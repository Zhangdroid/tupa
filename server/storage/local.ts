import { enableVectorClock } from './local-vector-clock';
import { connectStorage, type MetadataAdapter, type ObjectAdapter } from './contracts';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { constants, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { open, readFile, statfs, writeFile, unlink, mkdir, rename } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { random, type DB, type Storage, type Arg } from '../core/platform';

export function sqliteDatabase(root: string, migrations: string): MetadataAdapter {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const sqlite = new DatabaseSync(join(root, 'cloud.sqlite'));
  sqlite.exec(
    'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)',
  );
  function atomic(fn: () => void) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      fn();
      sqlite.exec('COMMIT');
    } catch (e) {
      sqlite.exec('ROLLBACK');
      throw e;
    }
  }
  try {
    // A failed release must not leave a partly migrated installation behind.
    atomic(() => {
      for (const name of readdirSync(migrations)
        .filter((n) => n.endsWith('.sql'))
        .sort()) {
        if (sqlite.prepare('SELECT 1 FROM migrations WHERE name=?').get(name)) continue;
        sqlite.exec(readFileSync(join(migrations, name), 'utf8'));
        sqlite.prepare('INSERT INTO migrations VALUES(?)').run(name);
      }
    });
  } catch (error) {
    sqlite.close();
    throw error;
  }
  const db: DB = {
    async all<T>(sql: string, ...args: Arg[]) {
      return sqlite.prepare(sql).all(...args) as T[];
    },
    async run(sql, ...args) {
      return Number(sqlite.prepare(sql).run(...args).changes);
    },
    async batch(statements) {
      atomic(() => {
        for (const [q, ...params] of statements) sqlite.prepare(q).run(...params);
      });
    },
  };
  enableVectorClock(db, sqlite);
  return {
    protocol: 'tupa.sqlite.v1',
    name: 'SQLite',
    db,
    async size() {
      const [row] = await db.all<{ bytes: number }>(
        'SELECT page_count*page_size AS bytes FROM pragma_page_count(),pragma_page_size()',
      );
      return row!.bytes;
    },
    close: () => sqlite.close(),
  };
}
export function localFiles(root: string): ObjectAdapter {
  function path(key: string) {
    if (!/^(assets\/)?[a-f0-9-]{36}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/.test(key))
      throw Error('invalid_key');
    return join(root, 'files', key);
  }
  // The upload lease reserves a unique destination key. A deterministic
  // staging name lets lease cleanup remove a crashed large assembly too.
  async function remove(file: string) {
    try {
      await unlink(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  const storage: Storage = {
    async range(key, size, start, end, signal) {
      const file = await open(path(key), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        if ((await file.stat()).size !== size) throw Error('asset_corrupt');
        let offset = start;
        return new ReadableStream({
          async pull(controller) {
            try {
              signal.throwIfAborted();
              const data = new Uint8Array(Math.min(256 * 1024, end - offset));
              const { bytesRead } = await file.read(data, 0, data.length, offset);
              if (!bytesRead) throw Error('asset_truncated');
              controller.enqueue(data.subarray(0, bytesRead));
              offset += bytesRead;
              if (offset === end) {
                await file.close();
                controller.close();
              }
            } catch (error) {
              await file.close();
              controller.error(error);
            }
          },
          async cancel() {
            await file.close();
          },
        });
      } catch (error) {
        await file.close();
        throw error;
      }
    },
    streams: {
      async assemble(key, parts, expected) {
        const target = path(key);
        const temp = target + '.assembling';
        await mkdir(dirname(target), { recursive: true, mode: 0o700 });
        const file = await open(temp, 'wx', 0o600);
        let published = false;
        try {
          const digest = createHash('sha256');
          let size = 0;
          for await (const part of parts) {
            size += part.byteLength;
            if (size > expected.size) return false;
            digest.update(part);
            await file.writeFile(part);
          }
          if (size !== expected.size || digest.digest('hex') !== expected.hash) return false;
          await file.sync();
          await file.close();
          await rename(temp, target);
          published = true;
          return true;
        } finally {
          await file.close();
          if (!published) await remove(temp);
        }
      },
      async openVerified(key, expected, start, end, signal) {
        const file = await open(
          path(key),
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        ).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (!file) return null;
        const blockSize = 256 * 1024;
        const blocks: Buffer[] = [];
        const read = async (position: number) => {
          const bytes = Buffer.allocUnsafe(Math.min(blockSize, expected.size - position));
          let offset = 0;
          while (offset < bytes.length) {
            const { bytesRead } = await file.read(
              bytes,
              offset,
              bytes.length - offset,
              position + offset,
            );
            if (!bytesRead) throw Error('asset_truncated');
            offset += bytesRead;
          }
          return bytes;
        };
        let streaming = false;
        try {
          const stat = await file.stat();
          if (!stat.isFile() || stat.size !== expected.size) return null;
          // Verify once on the same descriptor. Recheck each block at delivery
          // in case another process modifies a published file in place.
          const digest = createHash('sha256');
          for (let i = 0; i < expected.size; i += blockSize) {
            signal.throwIfAborted();
            const block = await read(i);
            digest.update(block);
            blocks.push(createHash('sha256').update(block).digest());
          }
          if (digest.digest('hex') !== expected.hash) return null;
          let position = start;
          const stream = new ReadableStream<Uint8Array>({
            async pull(controller) {
              try {
                signal.throwIfAborted();
                if (position < end) {
                  const index = Math.floor(position / blockSize);
                  const offset = index * blockSize;
                  const block = await read(offset);
                  if (!blocks[index]!.equals(createHash('sha256').update(block).digest()))
                    throw Error('asset_corrupt');
                  const next = Math.min(offset + block.length, end);
                  controller.enqueue(block.subarray(position - offset, next - offset));
                  position = next;
                }
                if (position >= end) {
                  await file.close();
                  controller.close();
                }
              } catch (error) {
                await file.close();
                controller.error(error);
              }
            },
            async cancel() {
              await file.close();
            },
          });
          streaming = true;
          return stream;
        } finally {
          if (!streaming) await file.close();
        }
      },
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(path(key))).buffer;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async put(key, value) {
      const file = path(key),
        tmp = file + '.' + random();
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(tmp, new Uint8Array(value), { mode: 0o600 });
      await rename(tmp, file);
    },
    async delete(key) {
      const file = path(key);
      await remove(file);
      await remove(file + '.assembling');
    },
  };
  return {
    protocol: 'tupa.objects.v1',
    async limit(stored) {
      const { bavail, blocks, bsize } = await statfs(root);
      // The database, its backups and the system need room to go on.
      const spare = Math.min(2e9, (blocks * bsize) / 20);
      return stored + bavail * bsize - spare;
    },
    storage,
  };
}
export function local(root: string, migrations: string) {
  return connectStorage(sqliteDatabase(root, migrations), localFiles(root));
}
