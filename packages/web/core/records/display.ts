import { core } from '@tupa/sdk/core';
import type { Snapshot, SyncState } from './types';

const wire: Record<SyncState, number> = {
  synced: 0,
  syncing: 1,
  offline: 2,
  blocked: 3,
  'signed-out': 4,
  demo: 5,
};

/** The same first-read and action decisions as the two native record stores. */
export function syncDisplay({ sync, lastSync }: Pick<Snapshot, 'sync' | 'lastSync'>) {
  const flags = core().tupa_sync_display(wire[sync], Number(lastSync != null));
  return {
    allowsEmpty: Boolean(flags & 1),
    showsNotice: Boolean(flags & 2),
    offersRetry: Boolean(flags & 4),
    allowsSync: Boolean(flags & 8),
    waiting: Boolean(flags & 16),
  };
}
