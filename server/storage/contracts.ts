// v1 metadata is a SQLite dialect contract. Binary data has no SQL dependency.
export type Arg = string | number | null;
export type Statement = [string, ...Arg[]];
export interface DB {
  all<T = Record<string, unknown>>(sql: string, ...args: Arg[]): Promise<T[]>;
  /** Directly affected rows for DML, excluding triggers and cascades. */
  run(sql: string, ...args: Arg[]): Promise<number>;
  /** All statements commit in order or all roll back. */
  batch(queries: Statement[]): Promise<void>;
}
export interface StreamStorage {
  /** Publish only after checking the final size and digest with bounded memory. */
  assemble(
    key: string,
    parts: AsyncIterable<Uint8Array>,
    expected: { size: number; hash: string },
  ): Promise<boolean>;
  /** Verify the immutable object before releasing any bytes. End is exclusive. */
  openVerified(
    key: string,
    expected: { size: number; hash: string },
    start: number,
    end: number,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array> | null>;
}
/** Native object-store uploads. Only complete makes the private object readable. */
export interface Multipart {
  start(key: string): Promise<string>;
  part(key: string, id: string, number: number, data: Uint8Array<ArrayBuffer>): Promise<string>;
  complete(key: string, id: string, tags: string[]): Promise<void>;
  abort(key: string, id: string): Promise<void>;
}
export interface Storage {
  multipart?: Multipart;
  /** Read exactly [start,end) from one immutable object. The caller verifies each block. */
  range?(
    key: string,
    size: number,
    start: number,
    end: number,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array> | null>;
  streams?: StreamStorage;
  /** Missing objects return null. Transport and integrity failures must throw. */
  get(key: string): Promise<ArrayBuffer | null>;
  /** Resolve only after all bytes are readable under this opaque key. */
  put(key: string, body: ArrayBuffer, purpose?: 'original'): Promise<void>;
  /** Removing a missing key succeeds. */
  delete(key: string): Promise<void>;
  /** Optional. Resolve only when every key is gone. A rejected page can be retried in full. */
  deleteMany?(keys: readonly string[]): Promise<void>;
}
export interface MetadataAdapter {
  protocol: 'tupa.sqlite.v1';
  /** Shown to the administrator, such as `SQLite`. */
  name?: string;
  /** How large the database is, in bytes. */
  size?(): Promise<number>;
  /** Bytes that the free plan of the provider covers. */
  included?: number;
  db: DB;
  close?(): void;
}
export interface ObjectAdapter {
  protocol: 'tupa.objects.v1';
  /** Shown to the administrator, such as `S3`. */
  name?: string;
  /** Bytes that the free plan of the provider covers. */
  included?: number;
  /**
   * How many bytes it can hold for all accounts, when it holds `stored` now. Leave it out where
   * nobody can tell. The administrator then has a fixed quota, like everyone else.
   */
  limit?(stored: number): Promise<number>;
  storage: Storage;
  close?(): void;
}
export function connectStorage(metadata: MetadataAdapter, objects: ObjectAdapter) {
  if (
    metadata.protocol !== 'tupa.sqlite.v1' ||
    !['all', 'run', 'batch'].every((key) => typeof metadata.db?.[key as keyof DB] === 'function')
  )
    throw Error('invalid_metadata_adapter');
  if (
    objects.protocol !== 'tupa.objects.v1' ||
    (objects.storage?.deleteMany !== undefined &&
      typeof objects.storage.deleteMany !== 'function') ||
    (objects.storage?.streams !== undefined &&
      (!objects.storage.streams ||
        typeof objects.storage.streams.assemble !== 'function' ||
        typeof objects.storage.streams.openVerified !== 'function')) ||
    !['get', 'put', 'delete'].every(
      (key) => typeof objects.storage?.[key as keyof Storage] === 'function',
    )
  )
    throw Error('invalid_object_adapter');
  return {
    db: metadata.db,
    storage: objects.storage,
    names: { records: metadata.name, files: objects.name },
    included: { records: metadata.included, files: objects.included },
    fileLimit: objects.limit && ((stored: number) => objects.limit!(stored)),
    recordBytes: metadata.size && (() => metadata.size!()),
    close() {
      try {
        objects.close?.();
      } finally {
        metadata.close?.();
      }
    },
  };
}
