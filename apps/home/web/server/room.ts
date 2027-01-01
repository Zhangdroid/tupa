import type { ServerStatus } from '@tupa/schemas/server-status';

/** What still fits: the account may allow more than the disk has, or the other way round. */
export const roomOf = ({ account, disk }: Pick<ServerStatus, 'account' | 'disk'>) =>
  Math.max(0, Math.min(account.quota - account.used, disk?.free ?? Infinity));

/** Steps of 1, 2 or 5 times a power of ten, so that a slider up to `most` has at most 200. */
export const stepFor = (most: number) => {
  const least = Math.max(1, most / 200);
  const ten = 10 ** Math.floor(Math.log10(least));
  return ten * [1, 2, 5, 10].find((times) => ten * times >= least)!;
};

/** What can be said for sure about the price of keeping things. Nothing where it is unknown. */
export const costOf = (
  status: Pick<ServerStatus, 'place' | 'files' | 'records' | 'disk' | 'account'>,
): 'gratis' | 'own' | 'aws' | undefined => {
  const { place, files, records, disk } = status;
  if (place === 'aws') return 'aws';
  if (files.included !== null) {
    // All that still fits has to be covered too.
    const covered = files.bytes + roomOf(status) <= files.included;
    return covered && (records.bytes ?? 0) <= (records.included ?? Infinity) ? 'gratis' : undefined;
  }
  return disk ? 'own' : undefined;
};
