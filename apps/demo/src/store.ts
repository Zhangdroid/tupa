import type { ObjectAdapter } from '../../../server/storage/contracts';
import { siteAddress } from './prepared';

/** What this browser keeps of the demo, across tabs and restarts. Nothing of it is ever sent. */
const name = 'tupa-demo';

let opening: Promise<IDBDatabase> | undefined;
const database = () =>
  (opening ??= new Promise((done, failed) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state');
      request.result.createObjectStore('files');
    };
    request.onsuccess = () => done(request.result);
    request.onerror = () => failed(request.error);
  }));

type Place = 'state' | 'files';
async function use<Result>(
  place: Place,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<Result>,
) {
  const transaction = (await database()).transaction(place, mode);
  return new Promise<Result>((done, failed) => {
    const request = work(transaction.objectStore(place));
    transaction.oncomplete = () => done(request.result);
    transaction.onerror = transaction.onabort = () => failed(transaction.error);
  });
}

/** A browser that keeps nothing forgets the changes with the page, and the demo still works. */
const forgetful = new Map<string, unknown>();

export const kept = {
  read: <Value>(key: string, place: Place = 'state') =>
    use<Value | undefined>(place, 'readonly', (store) => store.get(key)).catch(
      () => forgetful.get(`${place} ${key}`) as Value | undefined,
    ),
  write: (key: string, value: unknown, place: Place = 'state') =>
    use(place, 'readwrite', (store) => store.put(value, key)).catch(
      () => void forgetful.set(`${place} ${key}`, value),
    ),
  remove: (key: string, place: Place = 'state') =>
    use(place, 'readwrite', (store) => store.delete(key)).catch(
      () => void forgetful.delete(`${place} ${key}`),
    ),
  /** Everything whose name starts like this. */
  removeAll: (start: string, place: Place = 'files') =>
    use(place, 'readwrite', (store) =>
      store.delete(IDBKeyRange.bound(start, `${start}\uffff`)),
    ).catch(() => {
      for (const key of forgetful.keys())
        if (key.startsWith(`${place} ${start}`)) forgetful.delete(key);
    }),
};

/**
 * The files of one library, as a bucket would keep them. Those of the examples lie on the site and
 * come when someone looks at them. `examples` names them by their hash.
 */
export const keptObjects = (
  library: string,
  examples: () => Record<string, string>,
): ObjectAdapter => {
  const place = (key: string) => `${library}/${key}`;
  return {
    protocol: 'tupa.objects.v1',
    name: 'Browser',
    storage: {
      get: async (key) => {
        const own = await kept.read<ArrayBuffer>(place(key), 'files');
        const name = examples()[key.split('/').at(-2) ?? ''];
        if (own || !name) return own ?? null;
        const file = await fetch(siteAddress(name));
        return file.ok ? await file.arrayBuffer() : null;
      },
      put: async (key, body) => void (await kept.write(place(key), body, 'files')),
      delete: async (key) => void (await kept.remove(place(key), 'files')),
    },
  };
};
