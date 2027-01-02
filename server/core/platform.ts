import type { BackupCommand, BackupReport } from '@tupa/schemas/backups';
import type { AppCredential } from '@tupa/schemas/apps';
import type { VectorLookup } from '../memory/search';
import type { MemoryConfig } from '../memory/engine';
import type { Models } from '../ai/service';
import type { SmallModel } from '../ai/small';
import type { RecordCatalog } from '@tupa/schemas/catalog';
import type { World } from '../world/contracts';
import type { DB, Storage } from '../storage/contracts';
/** Ids sort in the order they were made, so the first record of a zone stays the first. */
export { uuid7 as id } from '@tupa/sdk/uuid';
export type { DB, Storage, Arg, Statement } from '../storage/contracts';
/** What only the host knows about itself. Everything in it is optional for the rest of the server. */
export interface Host {
  /** `local`, `cloudflare`, `aws` or another short name. */
  place: string;
  /** The disk that holds the data, where there is one that can fill up. */
  backups?(): Promise<BackupReport>;
  requestBackup?(command: BackupCommand): Promise<BackupReport>;
  receipt?(name: 'backup' | 'drill'): Promise<unknown>;
  disk?(): Promise<{ free: number; total: number }>;
}
export interface Platform {
  copyTargets?: string | undefined;
  host?: Host;
  /** Who keeps the records and the files, such as `SQLite` and `R2`. */
  names?: { records?: string | undefined; files?: string | undefined };
  /** Bytes that the free plans of the two cover. */
  included?: { records?: number | undefined; files?: number | undefined };
  /** How many bytes of files fit in all, when this many are stored now. */
  fileLimit?: ((stored: number) => Promise<number>) | undefined;
  /** How large the database is. */
  recordBytes?: (() => Promise<number>) | undefined;
  initialQuotaBytes?: number;
  models?: Models;
  /** Comes with the host and reads the lines that fill a form. The operator agreed to it. */
  smallModel?: SmallModel | undefined;
  memory?: MemoryConfig;
  vectorLookup?: VectorLookup;
  catalog?: RecordCatalog;
  /** Photos, places and weather. A missing source is a feature apps leave out. */
  world?: World;
  shareOrigin?: string | undefined;
  origin?: string | undefined;
  // The frontend page where an owner approves an AI client. Enables OAuth.
  connectPage?: string | undefined;
  passwordIterations?: number;
  pepper?: string | undefined;
  /** Reaches the provider that a person chose for the assistant. Tests replace it. */
  assistantFetch?: typeof fetch;
  db: DB;
  storage: Storage;
  registration: 'closed' | 'invite' | 'open';
  bootstrap?: string | undefined;
  /** Everything on this server is test data. Its owner may erase all of it with one request. */
  sandbox?: boolean | undefined;
  deliver?: (email: string, kind: string, token: string) => Promise<void>;
}
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function requireThat(
  condition: unknown,
  status = 400,
  message = 'invalid_request',
): asserts condition {
  if (!condition) throw new Failure(status, message);
}
export function hex(bytes: ArrayBuffer | Uint8Array) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const bytes = (s: string) => new TextEncoder().encode(s);
export const digest = async (data: string | ArrayBuffer) =>
  hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? bytes(data) : data));
export function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
  let n = 0;
  for (let i = 0; i < a.length; i++) n |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return n === 0;
}
export const day = 86400000;
// Record types an app credential can read or write in its zone.
export interface AppScope {
  credential: AppCredential;
  read: string[];
  write: string[];
}
export interface Principal {
  /** Uses a zone of someone else. Without `member` there is no account behind it. */
  guest?: boolean;
  member?: { joined: number; invite: string; since: number };
  appGrant?: string | null;
  appAccess?: string | null;
  app?: AppScope;
  user: string;
  device: string;
  token: string;
  scope: string;
  zone: string | null;
  space: string;
  zoneId: string;
  admin: number;
  verified: number;
}
