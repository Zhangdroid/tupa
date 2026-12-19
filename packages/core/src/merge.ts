// Merging imports into what the user already has. Pure: every function returns
// new values and leaves its input alone, so importing the same thing twice is
// a no-op.

import type { Expense } from './expense';
import type { Day, Item, Trip, TripHint } from './itinerary';
import { addDays, dateOf, timeOf } from './time';

export interface MergeResult {
  trip: Trip;
  /** Items that became new entries on a day or in the ideas. */
  added: number;
  /** Items that updated one already there, such as a planned flight now booked. */
  updated: number;
}

/**
 * Adds items to a trip. An item with a dated start goes to that day; one
 * without a start goes to the ideas. An item that matches one already in the
 * trip updates it instead: a booking replaces the planned flight on its day
 * (same confirmation code, flight number, route or title), and a dated item
 * that matches an idea moves it out of the ideas onto its day. Days are
 * created as needed, and the trip's dates grow to cover every dated item.
 * Items must be normalized.
 */
export function mergeItems(trip: Trip, items: readonly Item[]): MergeResult {
  const days: Day[] = trip.days.map((day) => ({ ...day, items: [...day.items] }));
  const ideas: Item[] = [...(trip.ideas ?? [])];
  let start = trip.start;
  let end = trip.end;
  let added = 0;
  let updated = 0;

  for (const item of items) {
    if (item.start === undefined) {
      const found = findUndated(days, ideas, item);
      if (found) {
        found.list[found.index] = combine(found.list[found.index]!, item);
        updated++;
      } else {
        ideas.push(item);
        added++;
      }
      continue;
    }

    const date = dateOf(item.start);
    const onDay = findOnDay(days, item);
    const idea = onDay ? -1 : ideas.findIndex((other) => sameIdea(other, item));
    if (onDay) {
      const day = days[onDay.day]!;
      const merged = combine(day.items[onDay.item]!, item);
      if (day.date === date) {
        day.items[onDay.item] = merged;
      } else {
        day.items.splice(onDay.item, 1);
        insert(dayFor(days, date), merged);
      }
      updated++;
    } else if (idea >= 0) {
      const [scheduled] = ideas.splice(idea, 1);
      insert(dayFor(days, date), combine(scheduled!, item));
      updated++;
    } else {
      insert(dayFor(days, date), item);
      added++;
    }
    if (start === undefined || date < start) start = date;
    if (end === undefined || date > end) end = date;
  }

  const merged: Trip = { ...trip, days };
  if (start !== undefined) merged.start = start;
  if (end !== undefined) merged.end = end;
  if (ideas.length > 0) merged.ideas = ideas;
  else delete merged.ideas;
  return { trip: merged, added, updated };
}

/** The newer item wins field by field; an exact time replaces a rough one. */
function combine(existing: Item, item: Item): Item {
  const merged = { ...existing, ...item };
  if (merged.start !== undefined && timeOf(merged.start) !== undefined) delete merged.timeOfDay;
  return merged;
}

function findOnDay(days: readonly Day[], item: Item): { day: number; item: number } | undefined {
  for (let d = 0; d < days.length; d++) {
    const list = days[d]!.items;
    for (let i = 0; i < list.length; i++) {
      if (sameThing(list[i]!, item, days[d]!.date)) return { day: d, item: i };
    }
  }
  return undefined;
}

/** An undated item matches an idea first, then anything already on a day. */
function findUndated(
  days: Day[],
  ideas: Item[],
  item: Item,
): { list: Item[]; index: number } | undefined {
  const idea = ideas.findIndex((other) => sameIdea(other, item));
  if (idea >= 0) return { list: ideas, index: idea };
  for (const day of days) {
    const index = day.items.findIndex((other) => sameIdea(other, item));
    if (index >= 0) return { list: day.items, index };
  }
  return undefined;
}

/** Without dates to compare, the same kind and code or title is the same thing. */
function sameIdea(existing: Item, item: Item): boolean {
  if (existing.kind !== item.kind) return false;
  if (existing.confirmation !== undefined && item.confirmation !== undefined) {
    return same(existing.confirmation, item.confirmation);
  }
  return same(existing.title, item.title);
}

function sameThing(existing: Item, booking: Item, dayDate: string): boolean {
  if (existing.kind !== booking.kind) return false;
  const bookingDate = dateOf(booking.start!);
  const existingDate = existing.start === undefined ? dayDate : dateOf(existing.start);
  const confirmed =
    existing.confirmation !== undefined &&
    booking.confirmation !== undefined &&
    same(existing.confirmation, booking.confirmation);
  // One stay has one code. One flight code often covers several legs, so legs
  // also need the same date.
  if (confirmed && booking.kind === 'lodging') return true;
  if (existingDate !== bookingDate) return false;
  if (confirmed) {
    return !hasDifferent(existing, booking, 'number') && !hasDifferent(existing, booking, 'title');
  }
  if (existing.confirmation !== undefined && booking.confirmation !== undefined) return false;
  if (existing.number && booking.number) return same(existing.number, booking.number);
  if (existing.kind === 'flight' || existing.kind === 'transport') {
    const a = existing.to?.code;
    const b = booking.to?.code;
    if (a !== undefined && b !== undefined) return same(a, b);
  }
  return same(existing.title, booking.title);
}

function hasDifferent(a: Item, b: Item, key: 'number' | 'title'): boolean {
  const x = a[key];
  const y = b[key];
  return x !== undefined && y !== undefined && !same(x, y);
}

function same(a: string, b: string): boolean {
  return a.replace(/\s+/g, '').toLowerCase() === b.replace(/\s+/g, '').toLowerCase();
}

function dayFor(days: Day[], date: string): Day {
  let index = days.findIndex((day) => day.date >= date);
  if (index >= 0 && days[index]!.date === date) return days[index]!;
  const day: Day = { date, items: [] };
  if (index < 0) index = days.length;
  days.splice(index, 0, day);
  return day;
}

/** Inserts before the first timed item that starts later; untimed items go last. */
function insert(day: Day, item: Item) {
  const time = item.start === undefined ? undefined : timeOf(item.start);
  if (time !== undefined) {
    const index = day.items.findIndex((other) => {
      const otherTime = other.start === undefined ? undefined : timeOf(other.start);
      return otherTime !== undefined && otherTime > time;
    });
    if (index >= 0) {
      day.items.splice(index, 0, item);
      return;
    }
  }
  day.items.push(item);
}

export interface ExpenseMergeResult {
  expenses: Expense[];
  added: number;
  /** Incoming expenses that were already there, such as a receipt read twice. */
  duplicates: number;
}

/**
 * Appends expenses that are not already there. Two expenses are the same when
 * they have the same currency, amount and date (or both have no date), and the
 * same booking code, merchant or title.
 */
export function mergeExpenses(
  existing: readonly Expense[],
  incoming: readonly Expense[],
): ExpenseMergeResult {
  const expenses = [...existing];
  let added = 0;
  let duplicates = 0;
  for (const expense of incoming) {
    if (expenses.some((other) => sameExpense(other, expense))) {
      duplicates++;
    } else {
      expenses.push(expense);
      added++;
    }
  }
  return { expenses, added, duplicates };
}

function sameExpense(a: Expense, b: Expense): boolean {
  if (a.currency !== b.currency || Math.abs(a.amount - b.amount) >= 0.005 || a.date !== b.date) {
    return false;
  }
  if (a.confirmation !== undefined && b.confirmation !== undefined) {
    return same(a.confirmation, b.confirmation);
  }
  if (a.merchant !== undefined && b.merchant !== undefined) return same(a.merchant, b.merchant);
  return same(a.title, b.title);
}

export interface TripSummary {
  title: string;
  start?: string | undefined;
  end?: string | undefined;
}

/**
 * Picks the trip an import most likely belongs to: a title match from the
 * hint counts most, then how many of the import's dates fall within the
 * trip's dates (with two days of slack for travel to and from). Returns
 * `undefined` when nothing fits, so the app can ask or offer a new trip.
 */
export function findTripFor<T extends TripSummary>(
  trips: readonly T[],
  dates: readonly string[],
  hint?: TripHint,
): T | undefined {
  let best: T | undefined;
  let bestScore = 0;
  for (const trip of trips) {
    let score = 0;
    if (trip.start !== undefined && trip.end !== undefined) {
      const from = addDays(trip.start, -2);
      const to = addDays(trip.end, 2);
      for (const date of dates) if (date >= from && date <= to) score += 1;
      if (
        hint?.start !== undefined &&
        hint.start <= trip.end &&
        (hint.end ?? hint.start) >= trip.start
      ) {
        score += 10;
      }
    }
    if (hint?.title !== undefined && same(hint.title, trip.title)) score += 100;
    if (score > bestScore) {
      best = trip;
      bestScore = score;
    }
  }
  return best;
}
