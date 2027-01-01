/** A file on its way to the server. The IDs are chosen once, so that a repeated try adds it once. */
export interface Waiting {
  /** Of the record that it will become. */
  id: string;
  op: string;
  name: string;
  file: Blob;
  folder?: string;
  /** The server refused it. It waits here until the person decides. */
  refused?: boolean;
}

/** Keeps files on this device until the server has them, also when the page closes. */
export interface UploadStore {
  all(): Promise<Waiting[]>;
  has(id: string): Promise<boolean>;
  put(item: Waiting): Promise<void>;
  remove(id: string): Promise<void>;
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error('storage_unavailable'));
  });

/** The name is known to `packages/web/account`, which erases it together with the account. */
export function browserUploads(user: string): UploadStore {
  let opened: Promise<IDBDatabase> | undefined;
  const open = () => {
    if (opened) return opened;
    const request = indexedDB.open(`tupa.files.${user}`, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('waiting', { keyPath: 'id' });
    const next = (opened = answer(request).then((db) => {
      const forget = () => {
        opened = undefined;
        db.close();
      };
      // Deleting the account erases this, and an open connection would hold that up.
      db.onversionchange = forget;
      db.onclose = forget;
      return db;
    }));
    next.catch(() => (opened = undefined));
    return next;
  };
  const files = async (mode: IDBTransactionMode) => {
    const transaction = (await open()).transaction('waiting', mode);
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      // A full disk shows up here and not at the request.
      transaction.onabort = () => reject(transaction.error ?? Error('storage_unavailable'));
    });
    // Reads take their answer from the request, so nobody listens to this one there.
    finished.catch(() => {});
    return { rows: transaction.objectStore('waiting'), finished };
  };
  return {
    // IDs sort by time, so this is the order in which they were added.
    all: async () => answer((await files('readonly')).rows.getAll() as IDBRequest<Waiting[]>),
    has: async (id) => (await answer((await files('readonly')).rows.count(id))) > 0,
    async put(item) {
      const { rows, finished } = await files('readwrite');
      rows.put(item);
      await finished;
    },
    async remove(id) {
      const { rows, finished } = await files('readwrite');
      rows.delete(id);
      await finished;
    },
  };
}
