import type { CloudRecord } from '@tupa/schemas';
import type { AppInfo } from '@tupa/app-web/session';
import declared from '../../shared/types.json';

/** The first record of the zone that holds everything of this app. */
export const directory = 'app.sample.list';
export const itemType = 'app.sample.item';
/** Which fields mean something to search and to an assistant. The iPhone app reads the same file. */
export const types: NonNullable<AppInfo['types']> = declared;

export interface Item {
  id: string;
  zoneId: string;
  title: string;
  /** Such as 2026-12-21. */
  day: string;
  notes: string;
  sample: boolean;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The newest day first. A field that a newer version wrote differently reads as empty. */
export const readItems = (records: readonly CloudRecord[]): Item[] =>
  records
    .filter((record) => record.type === itemType)
    .map(({ id, zoneId, payload }) => ({
      id,
      zoneId,
      title: text(payload.title),
      day: text(payload.day),
      notes: text(payload.notes),
      sample: payload.sample === true,
    }))
    // Ids begin with the time they were made.
    .sort((a, b) => (b.day + b.id > a.day + a.id ? 1 : -1));

export function byDay(items: readonly Item[]) {
  const days = new Map<string, Item[]>();
  for (const item of items) days.set(item.day, [...(days.get(item.day) ?? []), item]);
  return [...days].map(([day, items]) => ({ day, items }));
}
