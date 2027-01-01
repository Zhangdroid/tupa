import { upgrade, type CloudRecord } from '@tupa/schemas';
import {
  binQuery,
  eraseInput,
  inventoryQuery,
  type Inventory,
  type InventoryPage,
  type InventoryQuery,
  type InventoryZone,
} from '@tupa/schemas/inventory';
import { thumbnailLimit } from '@tupa/schemas/thumbnails';
import { json } from '../api/request';
import { quotaOf } from '../assets/quota';
import type { CloudApp } from '../api/types';
import { recheckPrincipal } from '../auth/credentials';
import { requireThat, type Arg, type Platform } from '../core/platform';
import { peoplePerLink } from '../sharing/members';
import { erase } from './erase';
import { normalize } from './records';
import { maySlip, meantIn, slips } from '@tupa/schemas/similar';

// The first record of a zone is its header, and record IDs sort by creation.
// A relation only joins two records, so it never stands for the whole.
const header = `(SELECT min(h.id) FROM records h
  WHERE h.zone=z.id AND h.deleted=0 AND h.type<>'tupa.relation')`;

const first = `(SELECT min(h.id) FROM records h WHERE h.zone=z.id AND h.type<>'tupa.relation')`;
// A zone that is one thing is deleted with that thing, whatever is left in it. `z` is the zone.
const binned = `(z.name<>'Personal' AND EXISTS(SELECT 1 FROM records f WHERE f.zone=z.id AND f.deleted=1
  AND f.id=${first}
  AND NOT EXISTS(SELECT 1 FROM records l WHERE l.zone=z.id AND l.type=f.type AND l.deleted=0)))`;
/** The files of a zone, without those that only the bin still holds. */
const keptFiles = `blobs b WHERE b.zone=z.id AND NOT ${binned}
  AND (NOT EXISTS(SELECT 1 FROM records r WHERE r.zone=b.zone AND r.deleted=1
      AND json_extract(r.doc,'$.payload.assetId')=b.hash)
    OR EXISTS(SELECT 1 FROM records r WHERE r.zone=b.zone AND r.deleted=0
      AND json_extract(r.doc,'$.payload.assetId')=b.hash))`;
/** When it was last changed. For what is in the bin, that is when it was deleted. */
const changedAt = `strftime('%Y-%m-%dT%H:%M:%fZ',CAST(substr(r.stamp,1,13) AS INTEGER)/1000.0,'unixepoch')`;

// Millisecond clocks can tie across devices and zones. The change log assigns
// one server-wide sequence per write, indexed by (zone, op).
const deletionOrder = '(SELECT seq FROM changes WHERE zone=r.zone AND op=r.op)';

const sizeOf = `(SELECT b.size FROM blobs b
  WHERE b.zone=r.zone AND b.hash=json_extract(r.doc,'$.payload.assetId'))`;

type Condition = { where: string; params: Arg[] };
/** Every word is somewhere in the record. */
const wordsOf = (q: string) => [...new Set(normalize(q).split(/\s+/).filter(Boolean))];
const says = (q: string): Condition => ({
  where: 'NOT EXISTS(SELECT 1 FROM json_each(?) w WHERE instr(r.search,w.value)=0)',
  params: [JSON.stringify(wordsOf(q))],
});
/**
 * Whether the name has every word. The database knows the small letters of English only, so a word is
 * also looked for with a capital at its start.
 */
const named = (q: string): Condition => ({
  where: `NOT EXISTS(SELECT 1 FROM json_each(?) w WHERE
    instr(${nameOf},json_extract(w.value,'$[0]'))=0 AND instr(${nameOf},json_extract(w.value,'$[1]'))=0)`,
  params: [JSON.stringify(wordsOf(q).map((word) => [word, capital(word)]))],
});
const capital = (word: string) => word.replace(/^./u, (letter) => letter.toUpperCase());
const nameOf = `lower(coalesce(${['title', 'name', 'subject', 'label', 'purchase.title']
  .map((field) => `json_extract(r.doc,'$.payload.${field}')`)
  .join(',')},''))`;
const fits = ({ types, during, q }: NonNullable<InventoryQuery['also']>): Condition | undefined => {
  const all: Condition[] = [];
  if (types)
    all.push({
      where: 'r.type IN (SELECT value FROM json_each(?))',
      params: [JSON.stringify(types)],
    });
  if (during)
    all.push({
      where: `EXISTS(SELECT 1 FROM json_each(?) d WHERE r.occurred>=json_extract(d.value,'$.from')
        AND r.occurred<json_extract(d.value,'$.to'))`,
      params: [
        JSON.stringify(
          during.map(({ from, to }) => ({
            from: new Date(from).toISOString(),
            to: new Date(to).toISOString(),
          })),
        ),
      ],
    });
  if (!all.length) return;
  if (q) all.push(says(q));
  return {
    where: `(${all.map(({ where }) => where).join(' AND ')})`,
    params: all.flatMap(({ params }) => params),
  };
};

// Someone can still open the zone, or accept an invitation to it.
const readable = "g.expires>? AND c.expires>? AND (c.state='active' OR c.redeem_by>?)";
const liveLink = `i.expires>? AND i.joined<${peoplePerLink}`;

/** What the owner keeps here, in every zone. Mounted under the login-session-only router. */
export function inventoryRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;

  /**
   * One page. `time` is what it says for each, `order` what it is sorted by, and `first` holds for
   * those that come before all others.
   */
  async function list(
    where: readonly string[],
    params: readonly Arg[],
    time: string,
    limit: number,
    tie = 'r.id',
    order = time,
    first?: Condition,
  ): Promise<InventoryPage> {
    // Order the narrow rows first, and read the documents of one page only.
    const rows = await db.all<{
      doc: string;
      occurred: string;
      bytes: number | null;
      thumbnail: number;
      named?: number;
    }>(
      `WITH page AS MATERIALIZED (
         SELECT r.rowid AS row,${time} AS at_time,${order} AS rank,${tie} AS tie,r.zone AS zone${first ? `,${first.where} AS named` : ''}
         FROM zones z JOIN records r ON r.zone=z.id
         WHERE ${where.join(' AND ')} ORDER BY ${first ? 'named DESC,' : ''}rank DESC,tie DESC,r.zone DESC LIMIT ?
       )
       SELECT r.doc,page.at_time AS occurred,${first ? 'page.named,' : ''}b.size AS bytes,
         EXISTS(SELECT 1 FROM thumbnails t WHERE t.zone=b.zone AND t.hash=b.hash) AS thumbnail
       FROM page JOIN records r ON r.rowid=page.row
       LEFT JOIN blobs b ON b.zone=r.zone AND b.hash=json_extract(r.doc,'$.payload.assetId')
       ORDER BY ${first ? 'page.named DESC,' : ''}page.rank DESC,page.tie DESC,page.zone DESC`,
      ...(first?.params ?? []),
      ...params,
      limit + 1,
    );
    const items = rows.slice(0, limit).map(({ doc, occurred, bytes, thumbnail }) => ({
      record: upgrade(JSON.parse(doc) as CloudRecord),
      occurred,
      bytes,
      thumbnail: thumbnail === 1,
    }));
    const last = items.at(-1);
    const isNamed = rows[limit - 1]?.named === 1;
    return {
      items,
      next:
        rows.length > limit && last
          ? {
              occurred: last.occurred,
              id: last.record.id,
              zoneId: last.record.zoneId,
              ...(order === sizeOf && { bytes: last.bytes! }),
              ...(first && { named: isNamed }),
            }
          : null,
    };
  }

  /**
   * What the words were meant to be, among the records that `where` allows. It reads the start of
   * each, where the names are, because it looks through all of them.
   */
  async function meantBy(
    q: string,
    where: readonly string[],
    params: readonly Arg[],
  ): Promise<Map<string, string> | undefined> {
    const words = wordsOf(q);
    const found = new Map<string, string>();
    if (words.length > 6) return;
    const from = `FROM zones z JOIN records r ON r.zone=z.id WHERE ${where.join(' AND ')}`;
    for (const word of words.filter(maySlip)) {
      const known = await db.all(
        `SELECT 1 ${from} AND instr(r.search,?)>0 LIMIT 1`,
        ...params,
        word,
      );
      if (known.length) continue;
      const near = await db.all<{ text: string }>(
        `SELECT substr(r.search,1,300) AS text ${from}
         AND EXISTS(SELECT 1 FROM json_each(?) s WHERE substr(r.search,1,300) LIKE s.value) LIMIT 200`,
        ...params,
        JSON.stringify(slips(word)),
      );
      const meant = meantIn(
        near.map(({ text }) => text),
        word,
      );
      if (!meant) return;
      found.set(word, meant);
    }
    return found.size ? found : undefined;
  }

  me.get('/data', async (c) => {
    const p = c.get('principal');
    requireThat(!Object.keys(c.req.query()).length);
    const now = Date.now();
    type Row = Pick<InventoryZone, 'id' | 'name' | 'files' | 'bytes' | 'changedAt'> & {
      header: string | null;
    };
    const [zones, types, people, quota] = await Promise.all([
      db.all<Row>(
        `SELECT z.id,z.name,CASE WHEN z.name='Personal' OR ${binned} THEN NULL ELSE
            (SELECT doc FROM records WHERE zone=z.id AND id=${header}) END AS header,
          (SELECT count(*) FROM ${keptFiles}) AS files,
          (SELECT coalesce(sum(b.size),0) FROM ${keptFiles}) AS bytes,
          (SELECT CAST(substr(json_extract(doc,'$.updatedAt'),1,13) AS INTEGER) FROM changes
            WHERE zone=z.id ORDER BY seq DESC LIMIT 1) AS changedAt
         FROM zones z WHERE z.space=? ORDER BY z.id`,
        p.space,
      ),
      db.all<{ zone: string; type: string; count: number }>(
        `SELECT zone,type,count(*) AS count FROM records
         WHERE zone IN (SELECT id FROM zones z WHERE space=? AND NOT ${binned}) AND deleted=0
         GROUP BY zone,type ORDER BY zone,type`,
        p.space,
      ),
      db.all<{ zone: string } & InventoryZone['people'][number]>(
        `SELECT * FROM (SELECT g.zone,c.id,'guest' AS via,coalesce(c.guest_name,c.label) AS name,g.role,c.state,
           min(g.expires,CASE c.state WHEN 'active' THEN c.expires ELSE c.redeem_by END) AS expiresAt
         FROM grants g JOIN contacts c ON c.id=g.contact
         WHERE c.owner=? AND ${readable}
         UNION ALL
         SELECT m.zone,u.id,'member',u.name,m.role,'active',NULL FROM zone_members m
         JOIN zones z ON z.id=m.zone JOIN users u ON u.id=m.user WHERE z.space=? AND u.deleting=0
         UNION ALL
         SELECT i.zone,i.id,'link',i.label,i.role,'link',i.expires FROM zone_invites i
         JOIN zones z ON z.id=i.zone WHERE z.space=? AND ${liveLink}
         ) ORDER BY zone,state='link',name`,
        p.user,
        now,
        now,
        now,
        p.space,
        p.space,
        now,
      ),
      quotaOf(platform, p.user),
    ]);
    // Bucket once, preserving SQL order even for zones without a record or a reader.
    const byType = Map.groupBy(types, (row) => row.zone);
    const byReader = Map.groupBy(people, (row) => row.zone);
    const page: Inventory = {
      version: 1,
      zones: zones.map((zone) => ({
        ...zone,
        header: zone.header ? upgrade(JSON.parse(zone.header) as CloudRecord) : null,
        personal: zone.name === 'Personal',
        types: (byType.get(zone.id) ?? []).map(({ type, count }) => ({ type, count })),
        people: (byReader.get(zone.id) ?? []).map(({ zone: _zone, ...person }) => person),
      })),
      quota,
    };
    await recheckPrincipal(platform, p);
    return c.json(page);
  });

  me.post('/data/records', async (c) => {
    const p = c.get('principal');
    const {
      view,
      types,
      within,
      shared,
      thumbnail,
      duplicates,
      q,
      similar,
      also,
      by,
      after,
      limit,
    } = inventoryQuery.parse(await json(c));
    const where = ['z.space=?', 'r.deleted=0', `NOT ${binned}`];
    const params: Arg[] = [p.space];
    const add = (condition: string, ...values: Arg[]) => {
      where.push(condition);
      params.push(...values);
    };
    if (view === 'things')
      add(`CASE WHEN z.name='Personal' THEN r.type<>'tupa.relation' ELSE r.id=${header} END`);
    if (types) add('r.type IN (SELECT value FROM json_each(?))', JSON.stringify(types));
    if (within)
      add(
        `EXISTS(SELECT 1 FROM json_each(?) w WHERE coalesce(json_extract(w.value,'$.zoneId'),r.zone)=r.zone
          AND (json_type(w.value,'$.types') IS NULL
            OR r.type IN (SELECT value FROM json_each(w.value,'$.types')))
          AND (json_type(w.value,'$.ids') IS NULL
            OR r.id IN (SELECT value FROM json_each(w.value,'$.ids'))))`,
        JSON.stringify(within),
      );
    if (shared) {
      const now = Date.now();
      add(
        `(EXISTS(SELECT 1 FROM grants g JOIN contacts c ON c.id=g.contact
            WHERE g.zone=r.zone AND ${readable})
          OR EXISTS(SELECT 1 FROM zone_members m JOIN users u ON u.id=m.user
            WHERE m.zone=r.zone AND u.deleting=0)
          OR EXISTS(SELECT 1 FROM zone_invites i WHERE i.zone=r.zone AND ${liveLink}))`,
        now,
        now,
        now,
        now,
      );
    }
    if (thumbnail === false)
      add(
        `r.type='tupa.photo' AND EXISTS(SELECT 1 FROM blobs b WHERE b.zone=r.zone AND b.size>?
          AND b.hash=json_extract(r.doc,'$.payload.assetId')
          AND NOT EXISTS(SELECT 1 FROM thumbnails t WHERE t.zone=b.zone AND t.hash=b.hash))`,
        thumbnailLimit,
      );
    const past: Condition[] = [];
    if (by === 'size') {
      add(`${sizeOf} IS NOT NULL`);
      if (after) {
        requireThat(after.bytes !== undefined);
        past.push({
          where: `(${sizeOf},r.id,r.zone)<(?,?,?)`,
          params: [after.bytes, after.id, after.zoneId],
        });
      }
    } else if (after && by === 'changed')
      past.push({
        where: `(${changedAt},r.id,r.zone)<(?,?,?)`,
        params: [after.occurred, after.id, after.zoneId],
      });
    else if (after && by !== 'name')
      past.push({
        where: '(r.occurred,r.id,r.zone)<(?,?,?)',
        params: [after.occurred, after.id, after.zoneId],
      });
    const pageFor = (words: string | undefined, instead?: typeof also) => {
      const filters = [...where];
      const values = [...params];
      const narrowed = [...past];
      // Without the words for a kind or a time, a name has to hold only what is left.
      const first = by === 'name' ? named(instead?.q ?? words ?? '') : undefined;
      if (first && after) {
        requireThat(after.named !== undefined);
        narrowed.push({
          where: `(${first.where},r.occurred,r.id,r.zone)<(?,?,?,?)`,
          params: [...first.params, Number(after.named), after.occurred, after.id, after.zoneId],
        });
      }
      if (words) {
        const [direct, other] = [says(words), instead && fits(instead)];
        filters.push(other ? `(${direct.where} OR ${other.where})` : direct.where);
        values.push(...direct.params, ...(other?.params ?? []));
      }
      if (duplicates) {
        // Count only the matching live records, before applying the cursor. Two references
        // in one zone use a single blob. Identical bytes elsewhere in another account
        // must never turn a unique file into a match.
        const count = duplicates === 'zones' ? 'count(DISTINCT zone)' : 'count(*)';
        const matching = filters.join(' AND ');
        filters.length = 0;
        filters.push(`r.rowid IN (
          WITH files AS MATERIALIZED (
            SELECT r.rowid AS row,r.zone,b.hash FROM zones z JOIN records r ON r.zone=z.id
            JOIN blobs b ON b.zone=r.zone AND b.hash=json_extract(r.doc,'$.payload.assetId')
            WHERE ${matching}
          )
          SELECT row FROM files WHERE hash IN (SELECT hash FROM files GROUP BY hash HAVING ${count}>1)
        )`);
      }
      return list(
        [...filters, ...narrowed.map((one) => one.where)],
        [...values, ...narrowed.flatMap((one) => one.params)],
        by === 'changed' ? changedAt : 'r.occurred',
        limit,
        'r.id',
        by === 'size' ? sizeOf : by === 'changed' ? changedAt : 'r.occurred',
        first,
      );
    };
    let page = await pageFor(q, also);
    if (q && similar && !page.items.length) {
      const meant = await meantBy(q, where, params);
      if (meant) {
        const right = (text: string) =>
          wordsOf(text)
            .map((word) => meant.get(word) ?? word)
            .join(' ');
        const found = await pageFor(
          right(q),
          also && { ...also, ...(also.q && { q: right(also.q) }) },
        );
        if (found.items.length) page = { ...found, meant: right(q) };
      }
    }
    await recheckPrincipal(platform, p);
    return c.json(page);
  });

  // What the owner deleted and has not erased yet. An erased record keeps no payload.
  const inBin = [
    'z.space=?',
    'r.deleted=1',
    "json_extract(r.doc,'$.payload')<>'{}'",
    `CASE WHEN z.name='Personal' THEN r.type<>'tupa.relation' ELSE r.id=${first} AND ${binned} END`,
  ];

  // Apps delete what is inside first, and the trip last. What went long before was not part of it.
  const wentAlong = [
    'z.space=?',
    'z.id=?',
    'r.deleted=1',
    "r.type<>'tupa.relation'",
    "json_extract(r.doc,'$.payload')<>'{}'",
    binned,
    `CAST(substr(r.stamp,1,13) AS INTEGER)>=(
       SELECT CAST(substr(f.stamp,1,13) AS INTEGER)-600000 FROM records f WHERE f.zone=z.id AND f.id=${first})`,
  ];

  me.post('/data/bin', async (c) => {
    const p = c.get('principal');
    const { zoneId, after, limit } = binQuery.parse(await json(c));
    const where = zoneId ? [...wentAlong] : [...inBin];
    const params = zoneId ? [p.space, zoneId] : [p.space];
    if (after) {
      // Keep the public cursor stable. Resolve its deletion in the owner's
      // history even after a restore. Erasure removes history, so replay the
      // tied millisecond in that case rather than skipping unread entries.
      where.push(`(${changedAt},${deletionOrder}) < (?,coalesce((
        SELECT h.seq FROM changes h JOIN zones owner ON owner.id=h.zone
        WHERE owner.space=? AND h.zone=? AND h.id=? AND json_extract(h.doc,'$.deleted')=1
          AND substr(json_extract(h.doc,'$.updatedAt'),1,13)=?
        ORDER BY h.seq DESC LIMIT 1
      ),9223372036854775807))`);
      params.push(
        after.occurred,
        p.space,
        after.zoneId,
        after.id,
        String(Date.parse(after.occurred)).padStart(13, '0'),
      );
    }
    const page = await list(where, params, changedAt, limit, deletionOrder);
    await recheckPrincipal(platform, p);
    return c.json(page);
  });

  me.post('/data/erase', async (c) => {
    const p = c.get('principal');
    const { zoneId, id } = eraseInput.parse(await json(c));
    const [thing] = await db.all<{ personal: number; op: string; head: number }>(
      `SELECT z.name='Personal' AS personal,r.op,
       (SELECT max(seq) FROM changes WHERE zone=z.id) AS head
       FROM zones z JOIN records r ON r.zone=z.id
       WHERE z.id=? AND r.id=? AND ${inBin.join(' AND ')}`,
      zoneId,
      id,
      p.space,
    );
    requireThat(thing, 404, 'not_in_bin');
    await recheckPrincipal(platform, p);
    return c.json({ done: await erase(platform, p, zoneId, id, thing) });
  });
}
