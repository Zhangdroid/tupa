/*
 * The counts themselves, in the database of one Durable Object. It is apart from the databases of the
 * servers in the same account, so nothing here can use up what they are allowed in a day.
 */

/** What one visitor pressed. */
export interface Pressed {
  site: string;
  lang: string;
  source: string;
  pressed: [page: string, name: string][];
}
/** How often something was pressed within one hour. */
export interface Row extends Omit<Pressed, 'pressed'> {
  /** Hours since 1970. */
  hour: number;
  page: string;
  name: string;
  count: number;
}

/** Someone who opened a site. The address and the browser are only used here and never kept. */
export interface Visitor extends Pick<Pressed, 'site' | 'lang' | 'source'> {
  address: string;
  browser: string;
}

/** The part of the storage of a Durable Object that is used here. */
export interface Sql {
  exec(query: string, ...values: (string | number)[]): { toArray(): object[] };
}

/** What a day may bring. Whatever comes after it is dropped, however hard someone tries. */
export const DAY = { visits: 50_000, rows: 5_000 };
/** The name under which a visitor is counted, once a day. */
export const VISIT = 'visit';
/** The hour, in UTC, at which a day of visitors begins. It is about midnight for the owner. */
const DAY_STARTS = 8;
/** A year and a bit, so that a month can be compared with the one a year before. */
const KEPT_HOURS = 400 * 24;

export class Counts {
  #sql: Sql;
  #now: () => number;

  constructor(sql: Sql, now = Date.now) {
    this.#sql = sql;
    this.#now = now;
    sql.exec(`CREATE TABLE IF NOT EXISTS counts(
      hour INTEGER, site TEXT, name TEXT, page TEXT, lang TEXT, source TEXT, count INTEGER NOT NULL,
      PRIMARY KEY(hour,site,name,page,lang,source)) WITHOUT ROWID`);
    sql.exec('CREATE TABLE IF NOT EXISTS salts(day INTEGER PRIMARY KEY, salt TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS seen(code TEXT PRIMARY KEY) WITHOUT ROWID');
    sql.exec(
      'CREATE TABLE IF NOT EXISTS days(day INTEGER PRIMARY KEY, visits INTEGER NOT NULL, rows INTEGER NOT NULL)',
    );
  }

  /**
   * Counts a visitor once a day. To know someone again on the same day, the address and the browser are
   * mixed with a random number, and only the result is kept. Nobody can turn it back, and once the
   * number is gone nobody can make it again either.
   */
  async visit({ address, browser, ...rest }: Visitor) {
    const day = this.#visitorDay();
    let [salt] = this.#sql.exec('SELECT salt FROM salts WHERE day=?', day).toArray() as {
      salt: string;
    }[];
    if (!salt) {
      this.forget();
      salt = { salt: crypto.randomUUID() + crypto.randomUUID() };
      this.#sql.exec('INSERT INTO salts VALUES(?,?)', day, salt.salt);
    }
    const text = JSON.stringify([salt.salt, rest.site, address, browser]);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const code = [...new Uint8Array(hash, 0, 16)].map((byte) => byte.toString(36)).join('.');
    const isNew = this.#sql
      .exec('INSERT INTO seen VALUES(?) ON CONFLICT DO NOTHING RETURNING code', code)
      .toArray().length;
    if (isNew) this.add({ ...rest, pressed: [['/', VISIT]] });
  }
  /** Drops what could tell that someone was here twice. */
  forget() {
    this.#sql.exec('DELETE FROM salts');
    this.#sql.exec('DELETE FROM seen');
  }
  #visitorDay = () => Math.floor((this.#now() / 3_600_000 - DAY_STARTS) / 24);
  /** When the day of visitors ends, in milliseconds since 1970. */
  endOfDay = () => ((this.#visitorDay() + 1) * 24 + DAY_STARTS) * 3_600_000;

  /** Whether it was counted. */
  add({ site, lang, source, pressed }: Pressed) {
    const hour = Math.floor(this.#now() / 3_600_000);
    const day = Math.floor(hour / 24);
    const [today] = this.#sql.exec('SELECT visits,rows FROM days WHERE day=?', day).toArray() as {
      visits: number;
      rows: number;
    }[];
    if (!today) this.#sql.exec('DELETE FROM counts WHERE hour<?', hour - KEPT_HOURS);
    if (today && (today.visits >= DAY.visits || today.rows + pressed.length > DAY.rows))
      return false;
    let added = 0;
    for (const [page, name] of pressed) {
      const [row] = this.#sql
        .exec(
          `INSERT INTO counts VALUES(?,?,?,?,?,?,1)
           ON CONFLICT DO UPDATE SET count=count+1 RETURNING count`,
          ...[hour, site, name, page, lang, source],
        )
        .toArray() as { count: number }[];
      if (row?.count === 1) added++;
    }
    this.#sql.exec(
      `INSERT INTO days VALUES(?,1,?)
       ON CONFLICT DO UPDATE SET visits=visits+1, rows=rows+excluded.rows`,
      ...[day, added],
    );
    return true;
  }

  since(hour: number) {
    return this.#sql
      .exec(
        `SELECT hour,site,name,page,lang,source,count FROM counts WHERE hour>=?
         ORDER BY hour DESC LIMIT 50000`,
        hour,
      )
      .toArray() as Row[];
  }
}
