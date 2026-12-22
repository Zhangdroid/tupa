import type { CloudRecord, Payload } from '@tupa/schemas';
import type { JoinedZones } from '@tupa/schemas/members';

export interface NewRecord {
  type: string;
  payload: Payload;
  /** A small file of this record, such as a photo. The record names it in `assetId`. */
  file?: Blob;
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
  pending: number;
  sync: SyncState;
  /** False until the first read from the device has finished. */
  ready: boolean;
  /** Zones of other people that this person joined. Their own have no entry. */
  zones?: JoinedZones;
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
export interface RecordStore {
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
  file(zoneId: string, assetId: string): Promise<Blob | undefined>;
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
