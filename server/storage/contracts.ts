// v1 metadata is a SQLite dialect contract. Binary data has no SQL dependency.
export type Arg = string | number | null;
export type Statement = [string, ...Arg[]];
export interface DB {
  all<T = Record<string, unknown>>(sql: string, ...args: Arg[]): Promise<T[]>;
  run(sql: string, ...args: Arg[]): Promise<number>;
  /** All statements commit in order or all roll back. */
  batch(queries: Statement[]): Promise<void>;
}
export interface Storage {
  /** Missing objects return null. Transport and integrity failures must throw. */
  get(key: string): Promise<ArrayBuffer | null>;
  /** Resolve only after all bytes are readable under this opaque key. */
  put(key: string, body: ArrayBuffer): Promise<void>;
  /** Removing a missing key succeeds. */
  delete(key: string): Promise<void>;
}
export interface MetadataAdapter {
  protocol: 'tupa.sqlite.v1';
  db: DB;
  close?(): void;
}
export interface ObjectAdapter {
  protocol: 'tupa.objects.v1';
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
    !['get', 'put', 'delete'].every(
      (key) => typeof objects.storage?.[key as keyof Storage] === 'function',
    )
  )
    throw Error('invalid_object_adapter');
  return {
    db: metadata.db,
    storage: objects.storage,
    close() {
      try {
        objects.close?.();
      } finally {
        metadata.close?.();
      }
    },
  };
}
