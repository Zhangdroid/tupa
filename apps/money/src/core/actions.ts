import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays } from '@tupa/app-web/time';
import {
  entryType,
  fromMinor,
  type Kind,
  type Limit,
  limitType,
  type Line,
  type Repeat,
} from './model';

export interface EntryInput {
  title: string;
  minor: number;
  back: number;
  currency: string;
  day: string;
  kind: Kind;
  repeat?: Repeat | undefined;
  /** A new receipt, or `null` to take it off. Nothing leaves it as it is. */
  receipt?: { file: Blob; mime: string } | null | undefined;
}
/** What a change of something that comes again counts for. */
export type Scope = 'on' | 'once';

const homeOf = (store: RecordStore) => store.getSnapshot().home!;

const payloadOf = ({ title, minor, back, currency, day, kind, ...more }: EntryInput) => ({
  title: title.trim(),
  amount: fromMinor(minor, currency),
  currency,
  day,
  category: kind,
  ...(back && { back: fromMinor(back, currency) }),
  ...(more.repeat && { repeat: more.repeat }),
  // The store names the file itself.
  ...(more.receipt && { mime: more.receipt.mime }),
});
const fileOf = ({ receipt }: EntryInput) => (receipt ? { file: receipt.file } : {});

/** The day of the month that is meant, when the opened one is in a shorter month. */
const monthDayOf = ({ entry, day }: Line, input: EntryInput) => {
  const meant = entry?.monthDay ?? Number(entry?.day.slice(8));
  return input.repeat === 'month' && input.day === day && meant > Number(day.slice(8))
    ? { monthDay: meant }
    : {};
};

/** Writes down what is new, all of it or nothing. The answer takes it back. */
export async function addEntries(store: RecordStore, inputs: readonly EntryInput[]) {
  const home = homeOf(store);
  const ids = await store.write(
    home,
    inputs.map((input) => ({
      ...{ kind: 'create', type: entryType, payload: payloadOf(input) },
      ...fileOf(input),
    })),
  );
  return () =>
    store.write(
      home,
      ids.map((id) => ({ kind: 'remove', id })),
    );
}

/** Changes the entry that was opened. */
export async function saveEntry(
  store: RecordStore,
  input: EntryInput,
  before: Line,
  scope: Scope = 'on',
) {
  const entry = before.entry!;
  const { id, zoneId, until, except } = entry;
  const next = { ...payloadOf(input), ...monthDayOf(before, input) };
  // The only one, or the first of all.
  if (!entry.repeat || (scope === 'on' && before.day === entry.day)) {
    const gone = [
      ...(entry.back && !input.back ? ['back'] : []),
      ...(entry.repeat && !input.repeat ? ['repeat', 'until', 'except', 'monthDay'] : []),
      ...(entry.receipt && input.receipt === null ? ['assetId', 'mime'] : []),
      ...(entry.monthDay && !('monthDay' in next) && input.repeat ? ['monthDay'] : []),
    ];
    return void (await store.write(zoneId, [
      {
        ...{ kind: 'update', id, patch: next, ...fileOf(input) },
        ...(gone.length && { unset: gone }),
      },
    ]));
  }
  const { repeat: _, ...once } = next;
  // The new one comes first: an interruption then leaves one too many instead of losing it.
  const [made, change]: [Write, Write] =
    scope === 'once'
      ? [
          { kind: 'create', type: entryType, payload: once, ...fileOf(input) },
          { kind: 'update', id, patch: { except: [...except, before.day] } },
        ]
      : [
          {
            ...{ kind: 'create', type: entryType, ...fileOf(input) },
            payload: {
              ...next,
              ...(input.repeat && until && { until }),
              ...(input.repeat && except.length && { except }),
              // A contract holds for what follows too.
              ...(input.receipt === undefined && entry.receipt),
            },
          },
          { kind: 'update', id, patch: { until: addDays(before.day, -1) } },
        ];
  await store.write(zoneId, [made, change]);
}

/** Takes away what was opened. Something that comes again ends there, or leaves out one time. */
export async function removeEntry(store: RecordStore, { entry, day }: Line, scope: Scope = 'on') {
  const { id, zoneId, repeat, until, except } = entry!;
  const write = (one: Write) => store.write(zoneId, [one]);
  if (repeat && scope === 'once') {
    await write({ kind: 'update', id, patch: { except: [...except, day] } });
    return () => write({ kind: 'update', id, patch: { except } });
  }
  if (repeat && day > entry!.day) {
    await write({ kind: 'update', id, patch: { until: addDays(day, -1) } });
    return () =>
      write({
        kind: 'update',
        id,
        ...(until ? { patch: { until } } : { patch: {}, unset: ['until'] }),
      });
  }
  await write({ kind: 'remove', id });
  return () => write({ kind: 'restore', id });
}

/** Sets the limit of a month, or takes it away without an amount. */
export async function saveLimit(
  store: RecordStore,
  before: Limit | undefined,
  limit: { minor: number; currency: string } | undefined,
) {
  const payload = limit && {
    amount: fromMinor(limit.minor, limit.currency),
    currency: limit.currency,
  };
  if (before && !payload)
    // Another device may have made one too.
    await store.write(
      before.zoneId,
      store
        .getSnapshot()
        .records.filter(({ type }) => type === limitType)
        .map(({ id }) => ({ kind: 'remove', id })),
    );
  else if (before && payload)
    await store.write(before.zoneId, [{ kind: 'update', id: before.id, patch: payload }]);
  else if (payload)
    await store.write(homeOf(store), [{ kind: 'create', type: limitType, payload }]);
}
