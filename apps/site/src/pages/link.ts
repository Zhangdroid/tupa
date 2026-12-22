/*
 * Reads import links of the Trip connector: `https://tupa.one/i#3.<data>`. The data is JSON,
 * compressed with raw DEFLATE and written as base64url. This only describes what a link holds. The
 * app checks every field again before it saves anything.
 *
 * Links stay valid, so every version keeps working: 1 called added plans `bookings`, 2 and 3 have
 * the shape below.
 */
const VERSION = 3;
const MAX_LENGTH = 200_000;
const MAX_BYTES = 1_000_000;
/** How many plans or expenses are shown before “and 3 more”. */
const ROWS = 5;

export interface Money {
  amount: number;
  currency: string;
}
export interface Row {
  title: string;
  /** `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, in the time of the place. */
  when?: string | undefined;
  money?: Money | undefined;
  /** The shop, if the title does not say it. */
  detail?: string | undefined;
}
export type Preview = { rows: Row[]; more: number } & (
  | {
      type: 'trip';
      title: string;
      destination?: string | undefined;
      start?: string | undefined;
      end?: string | undefined;
      plans: number;
      ideas: number;
      travelers: number;
    }
  | { type: 'add'; trip?: string | undefined; count: number }
  | { type: 'expenses'; trip?: string | undefined; count: number; totals: Money[] }
);
export type Problem = 'damaged' | 'large' | 'newer';
export type Link = { preview: Preview } | { problem: Problem } | undefined;

class Trouble extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const fields = (value: unknown): Fields => {
  if (!isFields(value)) throw new Trouble('damaged');
  return value;
};
const list = (value: unknown): Fields[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Trouble('damaged');
  return value.map(fields);
};
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;
const needed = (value: unknown) => {
  const found = text(value);
  if (!found) throw new Trouble('damaged');
  return found;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const day = (value: unknown) => {
  const found = text(value);
  if (found && !(DAY.test(found) && Date.parse(found))) throw new Trouble('damaged');
  return found;
};
/** A time of its own, a bare time on the day of the plan, or that day. */
const moment = (value: unknown, on?: string) => {
  const found = text(value);
  if (!found) return on;
  const whole = /^\d{2}:\d{2}$/.test(found) && on ? `${on}T${found}` : found;
  if (!(DAY.test(whole) || MOMENT.test(whole)) || !Date.parse(whole)) throw new Trouble('damaged');
  return whole;
};
const plan = (item: Fields, on?: string): Row => ({
  title: needed(item['title']),
  when: moment(item['start'], on),
});

const expense = (item: Fields): Row & { money: Money } => {
  const { amount } = item;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new Trouble('damaged');
  const title = needed(item['title']);
  const shop = text(item['merchant']);
  const on = day(item['date']);
  return {
    title,
    when: moment(on && item['time'], on),
    money: { amount, currency: needed(item['currency']).toUpperCase() },
    detail: shop === title ? undefined : shop,
  };
};

const totals = (rows: { money: Money }[]) => {
  const sums = new Map<string, number>();
  for (const { money } of rows)
    sums.set(money.currency, (sums.get(money.currency) ?? 0) + money.amount);
  return [...sums].map(([currency, sum]) => ({ amount: Math.round(sum * 100) / 100, currency }));
};

const first = (rows: Row[]) => ({
  rows: rows.slice(0, ROWS),
  more: Math.max(0, rows.length - ROWS),
});

const describe = (data: Fields): Preview => {
  const trip = isFields(data['trip']) ? data['trip'] : {};
  switch (data['type']) {
    case 'trip': {
      const plans = list(trip['days']).flatMap((on) => {
        const date = day(needed(on['date']));
        return list(on['items']).map((item) => plan(item, date));
      });
      const ideas = list(trip['ideas']).map((item) => plan(item));
      return {
        type: 'trip',
        title: needed(trip['title']),
        destination: text(trip['destination']),
        start: day(trip['start']),
        end: day(trip['end']),
        plans: plans.length,
        ideas: ideas.length,
        travelers: list(trip['travelers']).length,
        ...first([...plans, ...ideas]),
      };
    }
    case 'add':
    case 'bookings': {
      const rows = list(data['items'] ?? data['bookings']).map((item) => plan(item));
      if (!rows.length) throw new Trouble('damaged');
      return {
        type: 'add',
        trip: text(trip['title']),
        count: rows.length,
        ...first(rows),
      };
    }
    case 'expenses': {
      const rows = list(data['expenses']).map(expense);
      if (!rows.length) throw new Trouble('damaged');
      return {
        type: 'expenses',
        trip: text(trip['title']),
        count: rows.length,
        totals: totals(rows),
        ...first(rows),
      };
    }
    default:
      throw new Trouble('damaged');
  }
};

/** Stops as soon as a small link grows into something huge. */
const inflate = async (packed: Uint8Array<ArrayBuffer>) => {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  for (const reader = stream.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) return json + decoder.decode();
    size += value.length;
    if (size > MAX_BYTES) {
      void reader.cancel();
      throw new Trouble('large');
    }
    json += decoder.decode(value, { stream: true });
  }
};

/** What the part after `#` holds. Undefined when there is none. It never throws. */
export const readLink = async (hash: string): Promise<Link> => {
  const fragment = hash.replace(/^#/, '').trim();
  if (!fragment) return undefined;
  try {
    if (fragment.length > MAX_LENGTH) throw new Trouble('large');
    const [, version, data] = /^(\d{1,6})\.([\w-]+)=*$/.exec(fragment) ?? [];
    if (!data || !Number(version)) throw new Trouble('damaged');
    if (Number(version) > VERSION) throw new Trouble('newer');
    const packed = atob(data.replaceAll('-', '+').replaceAll('_', '/'));
    const json = await inflate(Uint8Array.from(packed, (c) => c.charCodeAt(0)));
    return { preview: describe(fields(JSON.parse(json))) };
  } catch (error) {
    return { problem: error instanceof Trouble ? error.problem : 'damaged' };
  }
};
