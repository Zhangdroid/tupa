// What the /i page shows for an import link. Pure: it reads the fragment with
// core's `decodeTripLink` and describes the payload; main.tsx draws it. The
// fragment never leaves the browser.

import {
  decodeTripLink,
  normalizeMoment,
  type ErrorCode,
  type Expense,
  type ImportPayload,
  type Item,
  type ItemKind,
} from '@tupa/core';

/** How many items or expenses the page lists before "And 3 more." */
export const PREVIEW_ROWS = 5;

export interface Money {
  amount: number;
  currency: string;
}

/** One line of the preview: an item or an expense. */
export interface Row {
  title: string;
  kind: ItemKind | 'expense';
  /** `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, local to the trip; absent for ideas. */
  when?: string;
  /** Expenses only. */
  money?: Money;
  /** Expenses only: the merchant, when it differs from the title. */
  detail?: string;
}

export type Preview =
  | {
      type: 'trip';
      title: string;
      destination?: string;
      start?: string;
      end?: string;
      /** Days with plans. */
      days: number;
      /** Items on a day. */
      plans: number;
      /** Items without a day. */
      ideas: number;
      travelers: number;
      rows: Row[];
      more: number;
    }
  | {
      type: 'add';
      /** The trip the link names, if it names one. */
      trip?: string;
      count: number;
      ideas: number;
      rows: Row[];
      more: number;
    }
  | {
      type: 'expenses';
      trip?: string;
      count: number;
      /** One total per currency, in the order they first appear. */
      totals: Money[];
      rows: Row[];
      more: number;
    };

export type LinkState =
  | { status: 'empty' }
  | { status: 'error'; code: ErrorCode }
  | { status: 'ok'; preview: Preview };

/** Reads `location.hash` (with or without the `#`) into what the page shows. */
export function readLink(hash: string): LinkState {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash;
  if (fragment.trim() === '') return { status: 'empty' };
  const result = decodeTripLink(fragment);
  if (!result.ok) return { status: 'error', code: result.code };
  return { status: 'ok', preview: previewOf(result.value) };
}

export function previewOf(payload: ImportPayload): Preview {
  switch (payload.type) {
    case 'trip': {
      const { trip } = payload;
      const dated = trip.days.flatMap((day) => day.items.map((item) => itemRow(item, day.date)));
      const ideas = (trip.ideas ?? []).map((item) => itemRow(item));
      const rows = [...dated, ...ideas];
      return {
        type: 'trip',
        title: trip.title,
        ...(trip.destination !== undefined && { destination: trip.destination }),
        ...(trip.start !== undefined && { start: trip.start }),
        ...(trip.end !== undefined && { end: trip.end }),
        days: trip.days.filter((day) => day.items.length > 0).length,
        plans: dated.length,
        ideas: ideas.length,
        travelers: trip.travelers?.length ?? 0,
        ...firstRows(rows),
      };
    }
    case 'add': {
      const rows = payload.items.map((item) => itemRow(item));
      return {
        type: 'add',
        ...(payload.trip?.title !== undefined && { trip: payload.trip.title }),
        count: rows.length,
        ideas: rows.filter((row) => row.when === undefined).length,
        ...firstRows(rows),
      };
    }
    case 'expenses': {
      const rows = payload.expenses.map(expenseRow);
      return {
        type: 'expenses',
        ...(payload.trip?.title !== undefined && { trip: payload.trip.title }),
        count: rows.length,
        totals: totalsOf(payload.expenses),
        ...firstRows(rows),
      };
    }
  }
}

function firstRows(rows: Row[]): { rows: Row[]; more: number } {
  return { rows: rows.slice(0, PREVIEW_ROWS), more: Math.max(0, rows.length - PREVIEW_ROWS) };
}

/** An item on `date`, or an idea when it has no date and no start. */
function itemRow(item: Item, date?: string): Row {
  const when = item.start === undefined ? date : (normalizeMoment(item.start, date) ?? date);
  return { title: item.title, kind: item.kind, ...(when !== undefined && { when }) };
}

function expenseRow(expense: Expense): Row {
  const when =
    expense.date === undefined
      ? undefined
      : expense.time === undefined
        ? expense.date
        : `${expense.date}T${expense.time}`;
  const detail =
    expense.merchant !== undefined && expense.merchant !== expense.title
      ? expense.merchant
      : undefined;
  return {
    title: expense.title,
    kind: 'expense',
    money: { amount: expense.amount, currency: expense.currency },
    ...(when !== undefined && { when }),
    ...(detail !== undefined && { detail }),
  };
}

/** Sums by currency, rounded to cents to hide floating-point noise. */
export function totalsOf(expenses: readonly Pick<Expense, 'amount' | 'currency'>[]): Money[] {
  const totals = new Map<string, number>();
  for (const { amount, currency } of expenses) {
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  return [...totals].map(([currency, amount]) => ({
    currency,
    amount: Math.round(amount * 100) / 100,
  }));
}
