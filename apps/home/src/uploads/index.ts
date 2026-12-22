import type { Account } from '@tupa/account';
import { isDemo } from '@tupa/account/demo';
import { useAccount } from '@tupa/account/react';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { assetHash } from '@tupa/sdk/assets';
import { assetCapabilities, uploadAsset } from '@tupa/sdk/large-assets';
import { useEffect, useSyncExternalStore } from 'react';
import { sendThumbnail } from '../data/files';
import { describeFile } from './describe';
import { createUploads, noUploads, type UploadQueue } from './queue';
import { browserUploads } from './store';

/** The browser reads and hashes this much at once. Anything larger goes in slices. */
const whole = 32 * 1024 * 1024;
const slice = 4 * 1024 * 1024;

async function hashOf(file: Blob) {
  if (file.size <= whole) return assetHash(await file.arrayBuffer());
  const digest = sha256.create();
  for (let at = 0; at < file.size; at += slice)
    digest.update(new Uint8Array(await file.slice(at, at + slice).arrayBuffer()));
  return bytesToHex(digest.digest());
}

function open(account: Account, user: { id: string; zoneId: string }): UploadQueue {
  const { zoneId } = user;
  /** Someone else may have signed in since. Their server must never get the files of this person. */
  const server = () => {
    const { state } = account;
    if (state.status !== 'signed-in' || state.user.id !== user.id) throw Error('account_changed');
    return account.client;
  };
  const endpoint = async () => {
    const client = server();
    // Asking for anything renews a token that has run out.
    await client.storage();
    server();
    return { origin: client.homeOrigin, zoneId, token: client.credentials.accessToken };
  };
  let direct = whole;
  const uploads = createUploads({
    store: browserUploads(user.id),
    hash: hashOf,
    describe: describeFile,
    server: {
      async limit() {
        const { directMaxBytes, multipartMaxBytes } = await assetCapabilities(await endpoint());
        direct = directMaxBytes;
        return Math.max(directMaxBytes, multipartMaxBytes);
      },
      async find(type, source) {
        for (const deleted of ['0', '1']) {
          const [found] = (await server().timeline({ type, source, deleted })).items;
          if (found) return found;
        }
        return undefined;
      },
      async send(file, hash) {
        if (file.size <= direct) {
          const data = await file.arrayBuffer();
          return server().upload(hash, data);
        }
        await uploadAsset(await endpoint(), { hash, size: file.size }, (start, end) =>
          file.slice(start, end).arrayBuffer(),
        );
      },
      async push(change) {
        await server().push([change]);
      },
    },
    async prepare(file, hash, type) {
      if (type === 'tupa.photo') await sendThumbnail(server(), zoneId, hash, file);
    },
    // Two tabs share the files that wait. The second one finds nothing left to do.
    ...(navigator.locks
      ? { alone: (id, work) => navigator.locks.request(`tupa-upload-${id}`, work) }
      : {}),
  });
  addEventListener('online', uploads.resume);
  addEventListener('beforeunload', (event) => {
    if (current?.uploads === uploads && uploads.atRisk()) event.preventDefault();
  });
  void uploads.start();
  return uploads;
}

let current: { user: string; uploads: UploadQueue } | undefined;
/** One queue for the person who is signed in. It goes on while they look at other pages. */
function uploadsOf(account: Account, user: { id: string; zoneId: string }) {
  if (current?.user !== user.id) {
    if (current) {
      removeEventListener('online', current.uploads.resume);
      current.uploads.close();
    }
    current = { user: user.id, uploads: open(account, user) };
  }
  return current.uploads;
}

const never = () => () => {};
const none = () => noUploads;
/** The files on their way. Used once around all pages, it goes on with those of an earlier visit. */
export function useUploads() {
  const { account, state } = useAccount();
  const user = !isDemo && state.status === 'signed-in' ? state.user : undefined;
  const queue = account && user ? uploadsOf(account, user) : undefined;
  const uploads = useSyncExternalStore(queue?.subscribe ?? never, queue?.getSnapshot ?? none, none);
  useEffect(() => {
    // Signed in again as the same person.
    if (queue?.getSnapshot().stopped === 'signed-out') queue.resume();
  }, [queue]);
  return { queue, uploads };
}
