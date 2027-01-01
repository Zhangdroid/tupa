import type { Database } from '@sqlite.org/sqlite-wasm';

/*
 * The library of a visitor is written while the demo is built, because writing it takes seconds. The
 * browser gets the finished database and moves it to today. `prepare.ts` writes it.
 */

/** What is known about a prepared library besides its database. */
export interface Prepared {
  /** When it was written, always half a second after noon in UTC, when it is the same day everywhere. */
  made: number;
  /** How many minutes the clock was ahead of UTC where it was written. */
  ahead: number;
  /** The ID of Alex in it. */
  person: string;
  deviceKey: string;
  /** The files behind its photos and papers, by their hash. */
  files: Record<string, string>;
}

/** Stand in for what is only known in the browser of the visitor. */
export const placeholder = { origin: 'https://demo.example', label: 'demo-browser' };

export const preparedAddress = (build: string, name: string) =>
  `/demo/assets/${name}-${build}.library`;

/** Where a file of the examples lies: beside the demo, or in the app that brings it. */
export const siteAddress = (name: string) => (name.startsWith('/') ? name : `/demo/${name}`);

/** The template of a new app has a library of its own, which only the checks open. */
export const libraryName = (locale: string, { isEmpty = false, app = '/' }) =>
  `${isEmpty ? 'empty' : app === '/sample/' ? 'sample' : 'full'}-${locale}`;

export async function pack(about: Prepared, data: Uint8Array) {
  const words = new TextEncoder().encode(JSON.stringify(about));
  const size = new Uint8Array(new Uint32Array([words.length]).buffer);
  const parts = new Blob([size, words, new Uint8Array(data)]);
  const small = parts.stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(small).arrayBuffer());
}
export async function unpack(file: ReadableStream<BufferSource>) {
  const parts = file.pipeThrough(new DecompressionStream('gzip'));
  const bytes = await new Response(parts).arrayBuffer();
  const [length] = new Uint32Array(bytes, 0, 1) as unknown as [number];
  const words = new TextDecoder().decode(new Uint8Array(bytes, 4, length));
  return { about: JSON.parse(words) as Prepared, data: new Uint8Array(bytes, 4 + length) };
}

const day = 24 * 3_600_000;
const dayIn = (time: number, timeZone?: string) => {
  const [year, month, date] = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(time)
    .split('-')
    .map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, date) / day;
};

export interface Visitor {
  now: number;
  person: string;
  origin: string;
  label: string;
}

/**
 * Moves everything in a prepared library to the time and the place of a visitor. A stamp of the
 * server keeps its distance to now. A date in the examples keeps its distance to today, where today
 * is the day at the place of the trip, or where a photo was taken. A time with the clock of the
 * place where all was written belongs to no place, such as that of a to-do, so it moves with the
 * days of the visitor. Older dates, such as birthdays, stay.
 */
export function moveIn(db: Database, about: Prepared, visitor: Visitor) {
  const passed = visitor.now - about.made;
  const from = Math.floor(about.made / day);
  const zones = new Map<string, number>();
  const here = dayIn(visitor.now) - from;
  for (const [zone, timeZone] of db.selectArrays(
    `SELECT zone,json_extract(doc,'$.payload.tripV1.timeZone') FROM records WHERE type='tupa.trip'`,
  ) as [string, string | null][])
    if (timeZone) zones.set(zone, dayIn(visitor.now, timeZone) - dayIn(about.made, timeZone));

  const texts: Record<string, string> = {
    [about.person]: visitor.person,
    [placeholder.origin]: visitor.origin,
    [placeholder.label]: visitor.label,
  };
  const pattern = new RegExp(
    `${about.person}|${placeholder.origin}|${placeholder.label}` +
      // A date, and maybe a time. Only the stamps of the server have a fraction of a second.
      String.raw`|(?<![\w-])(20[12]\d-\d\d-\d\d)(?:T(\d\d:\d\d:\d\d)(\.\d{3})?Z)?(?![\w-])` +
      // The clock of a place, as a photo has it.
      String.raw`|(?<![\w-])(20[12]\d-\d\d-\d\d)(T\d\d:\d\d:\d\d([+-])(\d\d):(\d\d))` +
      // Milliseconds since 1970.
      String.raw`|(?<![\w.-])(1[5-9]\d{11}|2\d{12})(?![\w.])`,
    'g',
  );
  const moved = (value: unknown, zone: unknown) => {
    if (typeof value === 'number')
      return value > 1.5e12 && value < 3e12 ? value + passed : (value as never);
    if (typeof value !== 'string') return value as never;
    const days = (zones.get(zone as string) ?? here) * day;
    return value.replace(
      pattern,
      (
        all,
        date?: string,
        time?: string,
        fraction?: string,
        there?: string,
        clock?: string,
        sign?: string,
        hours?: string,
        minutes?: string,
        stamp?: string,
      ) => {
        if (there) {
          const ahead = Number(`${sign}1`) * (Number(hours) * 60 + Number(minutes));
          const today = (time: number) => Math.floor((time + ahead * 60_000) / day) * day;
          const passes = ahead === about.ahead ? days : today(visitor.now) - today(about.made);
          const then = Date.parse(there) + passes;
          return new Date(then).toISOString().slice(0, 10) + clock;
        }
        if (stamp) return String(Number(stamp) + passed);
        if (!date) return texts[all]!;
        if (!time) return new Date(Date.parse(date) + days).toISOString().slice(0, 10);
        const isStamp = fraction && fraction !== '.000';
        const then = new Date(Date.parse(all) + (isStamp ? passed : days)).toISOString();
        return fraction ? then : then.replace('.000Z', 'Z');
      },
    );
  };
  db.createFunction('moved', (_, value, zone) => moved(value, zone), { arity: 2 });

  const own = db.selectObjects(
    "SELECT name,sql,type FROM sqlite_schema WHERE sql IS NOT NULL AND type IN ('table','trigger')",
  ) as { name: string; sql: string; type: string }[];
  const triggers = own.filter(({ type }) => type === 'trigger');
  const indexes = own.filter(({ sql }) => /^CREATE VIRTUAL TABLE/i.test(sql));
  const isPart = (name: string) =>
    /^(sqlite_|migrations$)/.test(name) ||
    indexes.some((index) => name === index.name || name.startsWith(`${index.name}_`));
  // Nothing happens here that the server would have to write down.
  db.exec('PRAGMA foreign_keys=OFF');
  db.transaction(() => {
    for (const { name } of triggers) db.exec(`DROP TRIGGER "${name}"`);
    for (const { name, type } of own) {
      if (type !== 'table' || isPart(name)) continue;
      const columns = db.selectValues('SELECT name FROM pragma_table_info(?)', [name]) as string[];
      const zone = columns.includes('zone') ? 'zone' : 'NULL';
      const sets = columns.map((column) => `"${column}"=moved("${column}",${zone})`);
      db.exec(`UPDATE "${name}" SET ${sets.join()}`);
    }
    for (const { name } of indexes) db.exec(`INSERT INTO "${name}"("${name}") VALUES('rebuild')`);
    for (const { sql } of triggers) db.exec(sql);
  });
  db.exec('PRAGMA foreign_keys=ON');
}
