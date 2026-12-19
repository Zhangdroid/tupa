// Tool handlers. They are pure functions of their input: validate, normalize,
// encode a link, describe it. Nothing is stored or logged.

import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  DEFAULT_CONFIG,
  ITEM_KINDS,
  LINK_SOFT_LIMIT,
  dateOf,
  daysBetween,
  encodeTripLink,
  formatIssues,
  linkBase,
  normalizeAdditions,
  normalizeExpenses,
  normalizeTrip,
  parseAdditions,
  parseExpenses,
  parseTrip,
  type Additions,
  type DeploymentConfig,
  type Expense,
  type Expenses,
  type ImportPayload,
  type ImportType,
  type Item,
  type ItemKind,
  type Result,
  type Trip,
} from '@tupa/core';
import { z } from 'zod';

import { LINK_META_KEY } from './link-meta';

export const ImportResultSchema = z.object({
  type: z.enum(['trip', 'add', 'expenses']),
  title: z.string().optional().describe('Trip title, if known.'),
  start: z.string().optional().describe('First date covered, YYYY-MM-DD.'),
  end: z.string().optional().describe('Last date covered, YYYY-MM-DD.'),
  days: z.int().optional().describe('Number of days in the trip.'),
  items: z.int().describe('Number of items or expenses.'),
  ideas: z.int().optional().describe('How many items have no day yet.'),
  kinds: z.partialRecord(z.enum(ITEM_KINDS), z.int()).optional().describe('Items by kind.'),
  totals: z
    .array(z.object({ currency: z.string(), amount: z.number() }))
    .optional()
    .describe('Expense totals by currency.'),
  linkLength: z.int().describe('Length of the link in the text result.'),
  long: z.boolean().describe('Whether the link may be too long for some apps.'),
});

export type ImportResult = z.output<typeof ImportResultSchema>;
type Summary = Omit<ImportResult, 'linkLength' | 'long'>;

export { LINK_META_KEY };

export interface ToolOptions {
  /** The deployment: where links point and what the app is called. */
  config?: DeploymentConfig | undefined;
  /**
   * The input already passed the tool's input schema, as it has when the MCP
   * SDK calls the handler, so only normalize it. Validating twice costs a
   * third of the CPU time a Worker on the free plan gets per request.
   */
  validated?: boolean | undefined;
}

/** Validates and normalizes, or only normalizes input the SDK validated. */
function check<T>(
  input: unknown,
  options: ToolOptions,
  parse: (input: unknown) => Result<T>,
  normalize: (value: T) => T,
): Result<T> {
  return options.validated ? { ok: true, value: normalize(input as T) } : parse(input);
}

export function importTrip(input: unknown, options: ToolOptions = {}): CallToolResult {
  const parsed = check<Trip>(input, options, parseTrip, normalizeTrip);
  if (!parsed.ok) return failure(parsed);
  const trip = parsed.value;
  const items = trip.days.flatMap((day) => day.items);
  const ideas = trip.ideas ?? [];
  return success({ type: 'trip', trip }, options, {
    type: 'trip',
    title: trip.title,
    ...range(trip.start, trip.end),
    ...(trip.start === undefined || trip.end === undefined
      ? {}
      : { days: daysBetween(trip.start, trip.end) + 1 }),
    items: items.length + ideas.length,
    ideas: ideas.length,
    kinds: countKinds([...items, ...ideas]),
  });
}

export function addToTrip(input: unknown, options: ToolOptions = {}): CallToolResult {
  const parsed = check<Additions>(input, options, parseAdditions, normalizeAdditions);
  if (!parsed.ok) return failure(parsed);
  const { items, trip } = parsed.value;
  const dates = items.flatMap((item) => (item.start === undefined ? [] : [dateOf(item.start)]));
  return success({ type: 'add', ...parsed.value }, options, {
    type: 'add',
    ...(trip?.title === undefined ? {} : { title: trip.title }),
    ...spanOf(dates),
    items: items.length,
    ideas: items.length - dates.length,
    kinds: countKinds(items),
  });
}

export function addExpenses(input: unknown, options: ToolOptions = {}): CallToolResult {
  const parsed = check<Expenses>(input, options, parseExpenses, normalizeExpenses);
  if (!parsed.ok) return failure(parsed);
  const { expenses, trip } = parsed.value;
  const dates = expenses.flatMap((expense) => (expense.date === undefined ? [] : [expense.date]));
  return success({ type: 'expenses', ...parsed.value }, options, {
    type: 'expenses',
    ...(trip?.title === undefined ? {} : { title: trip.title }),
    ...spanOf(dates),
    items: expenses.length,
    totals: totalsOf(expenses),
  });
}

function range(start: string | undefined, end: string | undefined) {
  return start === undefined || end === undefined ? {} : { start, end };
}

function spanOf(dates: string[]) {
  const sorted = [...dates].sort();
  return range(sorted[0], sorted.at(-1));
}

function totalsOf(expenses: readonly Expense[]): { currency: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const { currency, amount } of expenses) {
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  return [...totals].map(([currency, amount]) => ({
    currency,
    amount: Math.round(amount * 100) / 100,
  }));
}

function countKinds(items: readonly Item[]): Partial<Record<ItemKind, number>> {
  const counts: Partial<Record<ItemKind, number>> = {};
  for (const item of items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  return counts;
}

function success(payload: ImportPayload, options: ToolOptions, summary: Summary): CallToolResult {
  const config = options.config ?? DEFAULT_CONFIG;
  const link = encodeTripLink(payload, linkBase(config));
  if (link.tooLarge) return tooLarge(payload.type, config.appName);
  const result: ImportResult = { ...summary, linkLength: link.length, long: link.long };
  return {
    content: [{ type: 'text', text: resultText(result, link.url, config.appName) }],
    structuredContent: result,
    _meta: { [LINK_META_KEY]: link.url },
  };
}

function failure(result: Extract<Result<unknown>, { ok: false }>): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: `${result.message} Fix these fields and call the tool again:\n${formatIssues(result.issues)}`,
      },
    ],
  };
}

const TOO_LARGE_ADVICE: Record<ImportType, string> = {
  trip: 'Shorten long notes and leave out optional details, then call the tool again.',
  add: 'Send the items in smaller groups, one call per group.',
  expenses: 'Send the expenses in smaller groups, or leave out the receipt lines.',
};

function tooLarge(type: ImportType, app: string): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: `This is too much for one ${app} link. ${TOO_LARGE_ADVICE[type]}`,
      },
    ],
  };
}

const KIND_NAMES: Record<ItemKind, [string, string]> = {
  flight: ['flight', 'flights'],
  lodging: ['stay', 'stays'],
  transport: ['transfer', 'transfers'],
  activity: ['activity', 'activities'],
  restaurant: ['restaurant', 'restaurants'],
  note: ['note', 'notes'],
};

function count(n: number, [one, many]: readonly [string, string]): string {
  return `${n} ${n === 1 ? one : many}`;
}

function kindList(kinds: ImportResult['kinds']): string {
  return ITEM_KINDS.flatMap((kind) => {
    const n = kinds?.[kind];
    return n ? [count(n, KIND_NAMES[kind])] : [];
  }).join(', ');
}

/**
 * The text result. Models read it, so it is plain English with the link on its
 * own line. The card shows the same facts in the user's language.
 */
export function resultText(
  result: ImportResult,
  link: string,
  app: string = DEFAULT_CONFIG.appName,
): string {
  const kinds = kindList(result.kinds);
  const range =
    result.start === undefined
      ? ''
      : result.start === result.end
        ? ` (${result.start})`
        : ` (${result.start} to ${result.end})`;
  const into = result.title === undefined ? '' : ` to "${result.title}"`;
  const ideas = result.ideas ?? 0;
  const lines: string[] = [];
  if (result.type === 'trip') {
    const days = result.days === undefined ? 'no dates yet' : count(result.days, ['day', 'days']);
    lines.push(
      `The trip "${result.title}"${range} is ready to import: ${days}, ${count(result.items, ['item', 'items'])}${kinds ? ` (${kinds})` : ''}.`,
    );
    if (ideas > 0)
      lines.push(
        `${count(ideas, ['item has no day yet and stays an idea', 'items have no day yet and stay ideas'])}.`,
      );
  } else if (result.type === 'add') {
    lines.push(
      `${count(result.items, ['item is', 'items are'])} ready to add${into}${range}: ${kinds}.`,
    );
    if (ideas > 0)
      lines.push(
        `${count(ideas, ['item has no day and goes to the ideas', 'items have no day and go to the ideas'])}.`,
      );
    lines.push(
      `${app} adds them to the matching trip and updates any it already has instead of duplicating them.`,
    );
  } else {
    const totals = (result.totals ?? [])
      .map(({ currency, amount }) => `${amount.toFixed(2)} ${currency}`)
      .join(' and ');
    lines.push(
      `${count(result.items, ['expense is', 'expenses are'])} ready to add${into}${range}, ${totals} in total.`,
      `${app} skips any it already has.`,
    );
  }
  lines.push(
    `Give the user this link. Opening it on a device with ${app} shows a preview before anything is saved:`,
    link,
  );
  if (result.long) {
    const size = (result.linkLength / 1000).toFixed(1);
    lines.push(
      `The link is ${size} KB, over the ${LINK_SOFT_LIMIT / 1000} KB that every app handles. Some apps may cut it off, so share it whole, or split the import into smaller parts.`,
    );
  }
  return lines.join('\n');
}
