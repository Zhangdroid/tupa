import { kind, upgrade, uuid, type CloudRecord } from '@tupa/schemas';
import { z } from 'zod';
import { requireThat, type Arg, type Platform, type Principal } from '../core/platform';
import { memoryQuery, searchMemory } from '../memory/search';
import { normalize } from '../records/records';

const day = z.iso.date();
/** Fields that only programs need would crowd out what the person wrote. */
const compact = ({ id, zoneId, type, updatedAt, payload }: CloudRecord, revision: string) => ({
  revision,
  id,
  zoneId,
  type,
  updatedAt,
  payload,
});

/** Reading across everything a person keeps in Tupa, whichever app made it. */
export function memoryTools(platform: Platform, p: Principal) {
  const { db } = platform;
  const mine = `r.zone IN (SELECT id FROM zones WHERE space=?) AND r.deleted=0
    AND r.type NOT IN ('tupa.relation')`;
  return [
    {
      name: 'describe_library',
      description:
        'List the kinds of records this person has, with how many there are and when the newest was made. Call this when you do not know where something may be kept.',
      input: z.strictObject({}),
      effect: 'read' as const,
      run: async () => ({
        types: await db.all(
          `SELECT r.type,count(*) AS count,max(r.occurred) AS newest FROM records r
           WHERE ${mine} GROUP BY r.type ORDER BY count DESC LIMIT 100`,
          p.space,
        ),
      }),
    },
    {
      name: 'find_records',
      description:
        'List records from every app, newest first. Filter by type, by words that must all appear, or by day. Use it for exact names, or to go through everything of one type. Pass next as offset for more.',
      input: z.strictObject({
        type: kind.optional(),
        words: z.string().trim().max(200).optional(),
        from: day.optional(),
        to: day.optional(),
        offset: z.int().min(0).default(0),
        limit: z.int().min(1).max(50).default(20),
      }),
      effect: 'read' as const,
      async run(input: {
        type?: string | undefined;
        words?: string | undefined;
        from?: string | undefined;
        to?: string | undefined;
        offset: number;
        limit: number;
      }) {
        const where = [mine];
        const values: Arg[] = [p.space];
        const add = (sql: string, ...args: Arg[]) => {
          where.push(sql);
          values.push(...args);
        };
        if (input.type) add('r.type=?', input.type);
        for (const word of normalize(input.words ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 8))
          add('instr(r.search,?)>0', word);
        if (input.from) add('r.occurred>=?', input.from);
        // `occurred` is an instant, so any time of the last day sorts before this.
        if (input.to) add('r.occurred<?', input.to + 'U');
        const rows = await db.all<{ doc: string; op: string }>(
          `SELECT r.doc,r.op FROM records r WHERE ${where.join(' AND ')}
           ORDER BY r.occurred DESC,r.id DESC LIMIT ? OFFSET ?`,
          ...values,
          input.limit + 1,
          input.offset,
        );
        return {
          items: rows
            .slice(0, input.limit)
            .map((row) => compact(upgrade(JSON.parse(row.doc) as CloudRecord), row.op)),
          next: rows.length > input.limit ? input.offset + input.limit : null,
        };
      },
    },
    {
      name: 'get_record',
      description: 'Read one record in full by its id.',
      input: z.strictObject({ id: uuid }),
      effect: 'read' as const,
      async run({ id }: { id: string }) {
        const [row] = await db.all<{ doc: string; op: string }>(
          `SELECT r.doc,r.op FROM records r WHERE r.id=? AND r.deleted=0
           AND r.zone IN (SELECT id FROM zones WHERE space=?)`,
          id,
          p.space,
        );
        requireThat(row, 404, 'record_not_found');
        return compact(upgrade(JSON.parse(row.doc) as CloudRecord), row.op);
      },
    },
    {
      name: 'search_memory',
      description:
        'Search the text of notes, mail, files and events by meaning and words, with the passage that matched. Use it for questions such as "what was the name of that restaurant". Results are ranked, so the last ones may be unrelated.',
      input: z.strictObject({
        q: z.string().trim().min(1).max(256),
        day: day.optional().describe('Only for a question about one day'),
        timeZone: memoryQuery.shape.timeZone,
        limit: z.int().min(1).max(20).default(8),
      }),
      effect: 'read' as const,
      async run(input: object) {
        const { items, coverage } = await searchMemory(platform, p, { ...input, scope: 'all' });
        return {
          items: items.map(({ recordId, zoneId, type, title, excerpt, event }) => ({
            id: recordId,
            zoneId,
            type,
            title,
            excerpt,
            ...(event ? { event } : {}),
          })),
          coverage,
        };
      },
    },
  ];
}
