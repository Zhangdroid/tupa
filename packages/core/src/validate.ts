// Validation plus normalization. Input from a model or a link is untrusted, so
// everything goes through `parseTrip` or `parseBookings` before use.

import type { z } from 'zod';

import { ExpensesSchema, type Expense, type Expenses } from './expense';
import {
  AdditionsSchema,
  TripSchema,
  type Additions,
  type Day,
  type Item,
  type Place,
  type Trip,
} from './itinerary';
import { normalizeMoment } from './time';

export interface Issue {
  /** Where the problem is, e.g. `days[2].items[0].start`. Empty for the whole input. */
  path: string;
  message: string;
}

export type ErrorCode = 'invalid' | 'malformed' | 'unsupported-version' | 'too-large';

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: ErrorCode; message: string; issues: readonly Issue[] };

export function parseTrip(input: unknown): Result<Trip> {
  const parsed = TripSchema.safeParse(input);
  if (!parsed.success) return invalid('The trip is not valid.', parsed.error);
  return { ok: true, value: normalizeTrip(parsed.data) };
}

export function parseAdditions(input: unknown): Result<Additions> {
  const parsed = AdditionsSchema.safeParse(input);
  if (!parsed.success) return invalid('The items are not valid.', parsed.error);
  return { ok: true, value: normalizeAdditions(parsed.data) };
}

export function parseExpenses(input: unknown): Result<Expenses> {
  const parsed = ExpensesSchema.safeParse(input);
  if (!parsed.success) return invalid('The expenses are not valid.', parsed.error);
  return { ok: true, value: normalizeExpenses(parsed.data) };
}

/** Formats issues one per line, for a tool result a model can act on. */
export function formatIssues(issues: readonly Issue[]): string {
  return issues
    .map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
    .join('\n');
}

function invalid(message: string, error: z.ZodError): Result<never> {
  const issues = error.issues.map((issue) => ({
    path: formatPath(issue.path),
    message: issue.message,
  }));
  return { ok: false, code: 'invalid', message, issues };
}

function formatPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const key of path) {
    if (typeof key === 'number') out += `[${key}]`;
    else out += out ? `.${String(key)}` : String(key);
  }
  return out;
}

/**
 * Normalizes an already valid trip: days in date order with same-date days
 * merged, bare times expanded to the day's date, codes upper-cased, missing
 * trip dates taken from the days, and empty optional values removed.
 */
export function normalizeTrip(trip: Trip): Trip {
  const byDate = new Map<string, Day>();
  for (const day of trip.days) {
    const items = day.items.map((item) => normalizeItem(item, day.date));
    const existing = byDate.get(day.date);
    if (existing) {
      existing.items.push(...items);
      if (existing.title === undefined && day.title !== undefined) existing.title = day.title;
    } else {
      byDate.set(day.date, compact({ date: day.date, title: day.title, items }));
    }
  }
  const days = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const ideas = trip.ideas?.map((item) => normalizeItem(item));
  return compact({
    title: trip.title,
    destination: trip.destination,
    start: trip.start ?? days[0]?.date,
    end: trip.end ?? days.at(-1)?.date,
    tz: trip.tz,
    currency: trip.currency?.toUpperCase(),
    travelers: trip.travelers?.length ? trip.travelers : undefined,
    notes: trip.notes,
    days,
    ideas: ideas?.length ? ideas : undefined,
  });
}

export function normalizeAdditions(input: Additions): Additions {
  return compact({
    items: input.items.map((item) => normalizeItem(item)),
    trip: normalizeHint(input.trip),
  });
}

export function normalizeExpenses(input: Expenses): Expenses {
  return compact({
    expenses: input.expenses.map(normalizeExpense),
    trip: normalizeHint(input.trip),
  });
}

function normalizeHint<T extends object>(hint: T | undefined): T | undefined {
  return hint && Object.keys(hint).length > 0 ? compact(hint) : undefined;
}

/** Normalizes one expense: upper-cased codes, and empty lists removed. */
export function normalizeExpense(expense: Expense): Expense {
  return compact({
    ...expense,
    currency: expense.currency.toUpperCase(),
    place: expense.place ? normalizePlace(expense.place) : undefined,
    lineItems: expense.lineItems?.length ? expense.lineItems : undefined,
  });
}

/** Normalizes one item. `onDate` resolves bare `HH:MM` times. */
export function normalizeItem<T extends Item>(item: T, onDate?: string): T {
  const out: Record<string, unknown> = { ...item };
  if (item.start !== undefined) out['start'] = normalizeMoment(item.start, onDate);
  if (item.end !== undefined) {
    const startDate = (out['start'] as string | undefined)?.slice(0, 10) ?? onDate;
    out['end'] = normalizeMoment(item.end, startDate);
  }
  if (item.price) out['price'] = { ...item.price, currency: item.price.currency.toUpperCase() };
  for (const key of ['place', 'from', 'to'] as const) {
    const place = out[key] as Place | undefined;
    if (place) out[key] = normalizePlace(place);
  }
  return compact(out) as T;
}

function normalizePlace(place: Place): Place | undefined {
  const out = compact({ ...place, code: place.code?.toUpperCase() });
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Drops keys whose value is `undefined`, so payloads stay small and exact. */
function compact<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) out[key] = entry;
  }
  return out as T;
}
