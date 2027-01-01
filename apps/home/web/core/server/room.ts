import type { ServerStatus } from '@tupa/schemas/server-status';
import { core } from '@tupa/sdk/core';

const bytes = (value?: number | null) => BigInt(value ?? -1);

export const roomOf = ({ account, disk }: Pick<ServerStatus, 'account' | 'disk'>) =>
  Number(core().tupa_room(bytes(account.quota), bytes(account.used), bytes(disk?.free)));

export const stepFor = (most: number) => Number(core().tupa_step(bytes(most)));

const costs = [undefined, 'gratis', 'own', 'aws'] as const;
export const costOf = (
  status: Pick<ServerStatus, 'place' | 'files' | 'records' | 'disk' | 'account'>,
) => {
  const { place, files, records, disk } = status;
  return costs[
    core().tupa_cost(
      Number(place === 'aws'),
      bytes(disk?.free),
      bytes(roomOf(status)),
      bytes(files.bytes),
      bytes(files.included),
      bytes(records.bytes),
      bytes(records.included),
    )
  ];
};
