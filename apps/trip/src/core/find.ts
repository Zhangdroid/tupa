import { rightWords } from '@tupa/schemas/similar';
import { papersOf } from './papers';
import words from '../../shared/words.json';
import {
  type IdeaRecord,
  kindOf,
  type PurchaseRecord,
  type Stop,
  type TaskRecord,
  type TripView,
} from './model';

/** Something in a trip that has all the words. `why` is the line that has them, where the title has not. */
export type Hit = { why?: string } & (
  | { kind: 'plan'; stop: Stop }
  | { kind: 'idea'; idea: IdeaRecord }
  | { kind: 'expense'; purchase: PurchaseRecord }
  | { kind: 'task'; task: TaskRecord }
);

/** "cafe" finds "Café", and small letters find large ones. */
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** "TU219" finds "TU 219", and "HG40291" finds "HG-40291". Words without a digit stay as they are. */
const has = (all: string, word: string) =>
  all.includes(word) ||
  (/\d/.test(word) &&
    all.split('\n').some((line) => line.replace(/[\s-]/g, '').includes(word.replaceAll('-', ''))));

/** 酒店 finds every place to stay, whatever its name is, and 确认号 whatever has a number. */
function asked(text: string) {
  const said = plain(text).trim();
  const has = (names: string[]) => names.some((name) => plain(name) === said);
  const kind = Object.entries(words.looked).find(([, names]) => has(names))?.[0];
  return { kind, code: has(words.code) };
}

const partsOf = (text: string) => plain(text).split(/\s+/).filter(Boolean);

/** The words that were meant, for when nothing has the typed ones: "koyto hotel" is "kyoto hotel". */
export function meantWords(trip: TripView, text: string) {
  const plans = trip.days.flatMap(({ stops }) => stops.map(({ record }) => record.payload));
  const texts = [
    ...plans.flatMap(({ title, itineraryV1: { place, address, carrier, provider, notes } }) => [
      ...[title, place, address, carrier, provider, notes],
    ]),
    ...trip.ideas.flatMap(({ payload: { name, notes, address } }) => [name, notes, address]),
    ...trip.purchases.map(({ payload }) => payload.purchase.title),
    ...trip.tasks.map(({ payload }) => payload.title),
  ];
  return rightWords(
    texts.flatMap((one) => (one ? [plain(one)] : [])),
    partsOf(text),
  );
}

/**
 * Looks through everything in a trip: plans in the order of their days, then ideas, expenses and
 * the list. Every word must be somewhere in it, also in its notes or in its booking number.
 */
export function find(trip: TripView, text: string): Hit[] {
  const parts = partsOf(text);
  if (!parts.length) return [];
  const look = (title: string, ...others: (string | undefined)[]) => {
    const lines = others.flatMap((other) => other?.split('\n') ?? []).filter((line) => line.trim());
    const all = plain([title, ...lines].join('\n'));
    if (!parts.every((word) => has(all, word))) return undefined;
    const missing = parts.find((word) => !has(plain(title), word));
    const why = missing && lines.find((line) => has(plain(line), missing));
    return why ? { why: why.trim() } : {};
  };
  const about = asked(text);
  const suits = (kind: string, code: string | undefined) =>
    about.code && code ? { why: code } : about.kind === kind ? {} : undefined;
  const hits: Hit[] = [];
  for (const { stops } of trip.days)
    for (const stop of stops) {
      const { title, itineraryV1: plan } = stop.record.payload;
      const { place, address, confirmation, number, carrier, provider, seat, room, notes } = plan;
      const booking = [confirmation, number, carrier, provider, seat, room];
      const papers = papersOf(trip, stop.record.id).map(({ payload }) => payload.title);
      const hit =
        look(title, place, address, ...booking, ...papers, notes) ??
        suits(kindOf(plan.kind), confirmation);
      if (hit) hits.push({ kind: 'plan', stop, ...hit });
    }
  for (const idea of trip.ideas) {
    const { name, kind, notes, address, planV1 } = idea.payload;
    const hit =
      look(name, notes, address, planV1?.confirmation) ?? suits(kindOf(kind), planV1?.confirmation);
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
