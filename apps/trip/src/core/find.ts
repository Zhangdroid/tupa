import { papersOf } from './papers';
import type { IdeaRecord, PurchaseRecord, Stop, TaskRecord, TripView } from './model';

/** Something in a trip that has all the words. `why` is the line that has them, where the title has not. */
export type Hit = { why?: string } & (
  | { kind: 'plan'; stop: Stop }
  | { kind: 'idea'; idea: IdeaRecord }
  | { kind: 'expense'; purchase: PurchaseRecord }
  | { kind: 'task'; task: TaskRecord }
);

/** "cafe" finds "Café", and small letters find large ones. */
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Looks through everything in a trip: plans in the order of their days, then ideas, expenses and
 * the list. Every word must be somewhere in it, also in its notes or in its booking number.
 */
export function find(trip: TripView, text: string): Hit[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const look = (title: string, ...others: (string | undefined)[]) => {
    const lines = others.flatMap((other) => other?.split('\n') ?? []).filter((line) => line.trim());
    const all = plain([title, ...lines].join('\n'));
    if (!words.every((word) => all.includes(word))) return undefined;
    const missing = words.find((word) => !plain(title).includes(word));
    const why = missing && lines.find((line) => plain(line).includes(missing));
    return why ? { why: why.trim() } : {};
  };
  const hits: Hit[] = [];
  for (const { stops } of trip.days)
    for (const stop of stops) {
      const { title, itineraryV1: plan } = stop.record.payload;
      const { place, address, confirmation, number, carrier, provider, seat, room, notes } = plan;
      const booking = [confirmation, number, carrier, provider, seat, room];
      const papers = papersOf(trip, stop.record.id).map(({ payload }) => payload.title);
      const hit = look(title, place, address, ...booking, ...papers, notes);
      if (hit) hits.push({ kind: 'plan', stop, ...hit });
    }
  for (const idea of trip.ideas) {
    const { name, notes, address, planV1 } = idea.payload;
    const hit = look(name, notes, address, planV1?.confirmation);
    if (hit) hits.push({ kind: 'idea', idea, ...hit });
  }
  for (const purchase of trip.purchases) {
    const hit = look(purchase.payload.purchase.title ?? '');
    if (hit) hits.push({ kind: 'expense', purchase, ...hit });
  }
  for (const task of trip.tasks) {
    const hit = look(task.payload.title);
    if (hit) hits.push({ kind: 'task', task, ...hit });
  }
  return hits;
}
