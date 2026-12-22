import type { AppCredential } from '@tupa/schemas/apps';
import type { VectorLookup } from '../memory/search';
import type { MemoryConfig } from '../memory/engine';
import type { Models } from '../ai/service';
import type { RecordCatalog } from '@tupa/schemas/catalog';
import type { World } from '../world/contracts';
import type { DB, Storage } from '../storage/contracts';
export type { DB, Storage, Arg, Statement } from '../storage/contracts';
export interface Platform {
  initialQuotaBytes?: number;
  models?: Models;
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
export function id() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let now = Date.now();
  for (let i = 5; i >= 0; i--) {
    b[i] = now % 256;
    now = Math.floor(now / 256);
  }
  b[6] = 112 | (b[6]! & 15);
  b[8] = 128 | (b[8]! & 63);
  const v = hex(b);
  return [v.slice(0, 8), v.slice(8, 12), v.slice(12, 16), v.slice(16, 20), v.slice(20)].join('-');
}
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
  member?: { joined: number };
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
