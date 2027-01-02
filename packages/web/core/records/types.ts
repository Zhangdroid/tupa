import { core } from '@tupa/sdk/core';
import type { CloudRecord, Payload } from '@tupa/schemas';
import type { JoinedZones } from '@tupa/schemas/members';

export interface NewRecord {
  type: string;
  payload: Payload;
  /** A small file of this record, such as a photo. The record names it in `assetId`. */
  file?: Blob;
}

/**
 * For an app whose records are single things of the person, such as photos. They lie in the zone that
 * everyone has, `Snapshot.home`, where any other app finds them too. Without it, an app has zones of
 * its own.
 */
export interface PersonalRecords {
  /** The record types that the app shows. What else lies in the zone stays out of the snapshot. */
  types: readonly string[];
  /**
   * The header of zones of another app, such as `tupa.trip`. The snapshot has them too, to read only:
   * photos of a trip stand under its name.
   */
  beside?: string;
  /**
   * What the app needs from inside those zones, such as the list of a trip. The device then keeps
   * these zones too, so that it is all there without a connection.
   */
  inside?: {
    /** The record types that the snapshot has beside the headers. */
    types: readonly string[];
    /** Those of them that the app may add, change or remove. Without it, it only reads. */
    write?: readonly string[];
  };
}

/** Resolve a projection once per zone, including the read-only header of another app. */
export function recordsForZone({ types, beside, inside }: PersonalRecords, home: boolean) {
  const read = home ? types : [...(beside ? [beside] : []), ...(inside?.types ?? [])];
  const write = read.filter(
    (type) =>
      core().tupa_writable(0, 1, Number(home), Number(inside?.write?.includes(type) ?? false)) ===
      1,
  );
  return { read, write };
}

export function seenBy(personal: PersonalRecords, home: string) {
  const own = new Set(recordsForZone(personal, true).read);
  const others = new Set(recordsForZone(personal, false).read);
  return ({ zoneId, type }: Pick<CloudRecord, 'zoneId' | 'type'>) =>
    (zoneId === home ? own : others).has(type);
}

/** Validate the whole request before storing its first file or operation. */
export function checkWrites(
  personal: PersonalRecords,
  writes: readonly Write[],
  typeOf: (id: string) => string | undefined,
  home = false,
) {
  const allowed = new Set(recordsForZone(personal, home).write);
  for (const write of writes) {
    const type = write.kind === 'create' ? write.type : typeOf(write.id);
    if (!type || !allowed.has(type)) throw Error('not_writable');
  }
}

/** `blocked` means the server refused an edit. The edit stays on the device. */
export type SyncState = 'synced' | 'syncing' | 'offline' | 'blocked' | 'signed-out' | 'demo';

export interface Snapshot {
  /** Live records of every open zone, including edits that are not uploaded yet. */
  records: readonly CloudRecord[];
  /**
   * Zones of other people that this person joined, by the ID of the zone. A zone that is not here
   * belongs to this person. One that they left or were removed from is gone, with its records.
   */
  zones: Readonly<JoinedZones>;
  /** The zone that this person has from the start. Only in a store with `PersonalRecords`. */
  home?: string;
  pending: number;
  blockedBy?: 'behind' | 'attachment' | 'viewOnly' | undefined;
  lastSync?: number | undefined;
  sync: SyncState;
  /** How much of a long first copy is on this device already, from 0 to 1. */
  arriving?: number;
  /** False until the first read from the device has finished. */
  ready: boolean;
  /** The device refused storage, so nothing can be read or saved. */
  failed?: boolean;
}

export type Write =
  | { kind: 'create'; type: string; payload: Payload; file?: Blob }
  | { kind: 'update'; id: string; patch: Payload; unset?: string[]; file?: Blob }
  | { kind: 'remove' | 'restore'; id: string };

/**
 * What a screen needs from storage. The same interface is served by memory (samples and tests)
 * and by the offline replica, so a screen never knows which one it has.
 */
export interface PendingRecord {
  id: string;
  operations: string[];
  revisionConflict: boolean;
  supersededFields: number;
  deletionSuperseded: boolean;
  paused: boolean;
  failed: boolean;
}

export type RecoveryRequest = {
  id: string;
  operations: readonly string[];
  action: 'pause' | 'retry' | 'export';
};

export interface RecordStore {
  /** Only durable stores have a recovery queue. Never put the export in a diagnostic report. */
  pendingRecords?(
    zoneId: string,
    after?: string,
  ): Promise<{ items: PendingRecord[]; next?: string }>;
  recover?(zoneId: string, request: RecoveryRequest): Promise<string | undefined>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => Snapshot;
  /** Start a private zone whose first record is `header`. Returns once it is saved on the device. */
  createZone(
    label: string,
    header: NewRecord,
    more?: readonly NewRecord[],
  ): Promise<{ zoneId: string; id: string }>;
  /**
   * Apply writes in order. Resolves with the ids of the created records. To move something between
   * types, create the new record first: an interruption then leaves a copy instead of losing it.
   */
  write(zoneId: string, writes: readonly Write[]): Promise<string[]>;
  /** The file that a record of this zone names in `assetId`. Nothing when it cannot be reached. */
  assetLink?(zoneId: string, assetId: string): Promise<string | undefined>;
  file(zoneId: string, assetId: string, cacheOnly?: boolean): Promise<Blob | undefined>;
  /** The small copy of a photo. Nothing when there is none yet, or when it cannot be reached. */
  thumbnail(zoneId: string, assetId: string): Promise<Blob | undefined>;
  /** Keeps a small copy that this device has made, for this one and all others. */
  keepThumbnail(zoneId: string, assetId: string, file: Blob): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

export const emptySnapshot: Snapshot = {
  records: [],
  zones: {},
  pending: 0,
  sync: 'syncing',
  ready: false,
};
