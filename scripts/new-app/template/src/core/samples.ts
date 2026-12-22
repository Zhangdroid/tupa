import { homeZone, type RecordStore } from '@tupa/app-web/records';
import { addDays, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import chinese from '../../shared/samples.zh-Hans.json';
import { directory, itemType, readItems } from './model';

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string) {
  const samples = locale.startsWith('zh') ? chinese : english;
  await store.write(
    await homeZone(store, directory),
    // `day` counts from today.
    samples.map(({ title, day, notes = '' }) => ({
      kind: 'create',
      type: itemType,
      payload: { title, day: addDays(today(), day), notes, sample: true },
    })),
  );
}

const samplesIn = (store: RecordStore) =>
  readItems(store.getSnapshot().records).filter((item) => item.sample);

export const hasSamples = (store: RecordStore) => samplesIn(store).length > 0;

export async function removeSamples(store: RecordStore) {
  const items = samplesIn(store);
  for (const zoneId of new Set(items.map((item) => item.zoneId)))
    await store.write(
      zoneId,
      items.filter((item) => item.zoneId === zoneId).map(({ id }) => ({ kind: 'remove', id })),
    );
}
