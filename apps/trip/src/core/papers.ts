import type { RecordStore, Write } from '@tupa/app-web/records';
import type { PaperRecord, TripView } from './model';

/** What a person would show at a gate or a desk. A browser and every phone can open these. */
export const paperTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
/** The largest file that one request carries. */
export const paperBytes = 32 * 1024 * 1024;

export const papersOf = (trip: Pick<TripView, 'papers'>, plan: string) =>
  trip.papers.filter(({ payload }) => payload.planId === plan);

/** Keeps tickets with a plan. Each is an ordinary file, so the main app shows them too. */
export async function addPapers(
  store: RecordStore,
  zoneId: string,
  plan: string,
  files: readonly { name: string; file: Blob }[],
) {
  const added = await store.write(
    zoneId,
    files.map(({ name, file }) => ({
      kind: 'create' as const,
      type: 'tupa.file',
      // "Boarding pass.pdf" is a boarding pass. The list says what kind of file it is.
      payload: {
        title: name.replace(/\.\w{1,5}$/, '').trim() || name,
        mime: file.type,
        planId: plan,
      },
      file,
    })),
  );
  return () =>
    store.write(
      zoneId,
      added.map((id) => ({ kind: 'remove' as const, id })),
    );
}

/** A plan that becomes an idea, or the other way round, is another record. Its papers go along. */
export const handOver = (papers: readonly PaperRecord[], to: string): Write[] =>
  papers.map(({ id }) => ({ kind: 'update', id, patch: { planId: to } }));
