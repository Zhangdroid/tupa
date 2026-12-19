// Expenses: what was spent on a trip, who paid and how it is shared.
//
// The same shape fits all three ways an expense arrives: an assistant that
// read a receipt photo or an email, a receipt the app scans itself, and
// manual entry. Only `title`, `amount` and `currency` are required, so manual
// entry can stay quick; a scanned receipt fills in the rest. The app adds what
// a stored record needs (id, zone, clock, where it came from, the photo).

import { z } from 'zod';

import { LIMITS, PlaceSchema, TripHintSchema, currency, localDate, text } from './itinerary';

export const EXPENSE_CATEGORIES = [
  'lodging',
  'transport',
  'food',
  'groceries',
  'activities',
  'shopping',
  'fees',
  'other',
] as const;

const amount = z.number().min(0).max(1e9);

export const ShareSchema = z
  .strictObject({
    name: text(100).describe('A traveler, by the name used in paidBy.'),
    share: z
      .number()
      .positive()
      .max(1000)
      .optional()
      .describe('Relative share, e.g. 2 for someone who pays double. Default 1.'),
    amount: amount.optional().describe('Exact amount this person owes, in the expense currency.'),
  })
  .meta({ id: 'Share' });

export const LineItemSchema = z
  .strictObject({
    name: text(200),
    amount: z.number().min(-1e9).max(1e9).describe('Line total; negative for a discount.'),
    quantity: z.number().positive().max(1e6).optional(),
  })
  .meta({ id: 'LineItem' });

export const ExpenseSchema = z
  .strictObject({
    title: text(200).describe('What it was for, e.g. "Dinner at Hodad\'s" or "Zoo tickets".'),
    amount: amount
      .positive()
      .describe('Total paid in major units, with tax and tip, e.g. 86.4. Not a minor-unit count.'),
    currency,
    date: localDate.optional().describe('Date on the receipt, YYYY-MM-DD.'),
    time: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a local time as HH:MM.')
      .optional()
      .describe('Local time on the receipt, HH:MM.'),
    category: z.enum(EXPENSE_CATEGORIES).optional(),
    merchant: text(200).optional().describe('Business name as printed, e.g. "San Diego Zoo".'),
    place: PlaceSchema.optional(),
    paidBy: text(100).optional().describe('Name of the traveler who paid.'),
    split: z
      .array(ShareSchema)
      .min(1)
      .max(LIMITS.travelers)
      .optional()
      .describe(
        'Who shares the cost. Names only for an equal split; a share for each, or an exact amount for each that adds up to the total.',
      ),
    lineItems: z
      .array(LineItemSchema)
      .max(LIMITS.lineItems)
      .optional()
      .describe('Lines from the receipt, if it has them.'),
    tax: amount.optional(),
    tip: amount.optional(),
    confirmation: text(64)
      .optional()
      .describe('Booking code, when the expense pays for a booking on the trip.'),
    notes: text(2000).optional(),
  })
  .superRefine((expense, ctx) => {
    if (expense.time !== undefined && expense.date === undefined) {
      ctx.addIssue({ code: 'custom', path: ['time'], message: 'A time needs a date.' });
    }
    checkSplit(expense, ctx);
  })
  .meta({ id: 'Expense', description: 'One expense, such as a receipt.' });

export const ExpensesSchema = z.strictObject({
  expenses: z.array(ExpenseSchema).min(1).max(LIMITS.expenses),
  trip: TripHintSchema.optional(),
});

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type Share = z.output<typeof ShareSchema>;
export type LineItem = z.output<typeof LineItemSchema>;
export type Expense = z.output<typeof ExpenseSchema>;
export type Expenses = z.output<typeof ExpensesSchema>;

function checkSplit(expense: z.output<typeof ExpenseSchema>, ctx: z.RefinementCtx) {
  const split = expense.split;
  if (split === undefined) return;
  const seen = new Set<string>();
  split.forEach((share, i) => {
    const key = share.name.toLowerCase();
    if (seen.has(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['split', i, 'name'],
        message: `${share.name} is in the split twice.`,
      });
    }
    seen.add(key);
    if (share.share !== undefined && share.amount !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['split', i],
        message: 'Give a share or an amount, not both.',
      });
    }
  });
  const withAmount = split.filter((share) => share.amount !== undefined).length;
  const withShare = split.filter((share) => share.share !== undefined).length;
  if (withAmount > 0 && withAmount < split.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['split'],
      message: 'Give an amount for everyone in the split, or for no one.',
    });
  } else if (withShare > 0 && withShare < split.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['split'],
      message: 'Give a share for everyone in the split, or for no one.',
    });
  } else if (withAmount === split.length) {
    const sum = split.reduce((total, share) => total + (share.amount ?? 0), 0);
    // Allow rounding by a cent per person.
    if (Math.abs(sum - expense.amount) > 0.01 * split.length + 1e-9) {
      ctx.addIssue({
        code: 'custom',
        path: ['split'],
        message: `The split adds up to ${round(sum)}, not the total of ${expense.amount}.`,
      });
    }
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
