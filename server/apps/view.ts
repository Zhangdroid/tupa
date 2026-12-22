import type { Principal, DB } from '../core/platform';
import { eventTypes } from '../memory/events';
import { declaredTypes } from './declarations';

interface SearchRow {
  type: string;
  anchor: string;
  title: string;
  start: number | null;
  status: string | null;
  details: string;
}

/** What one app credential may see right now, for services that rank text. */
export interface AppView {
  whole: string[];
  roles: [string, string | undefined, string | undefined][];
  /** Every type with at least one visible field. */
  types: string[];
  /** Pairs of type and permitted anchor prefix. */
  anchors: [string, string][];
  /** Types whose start time this app may learn. */
  dated: string[];
  release<T extends SearchRow>(row: T): T | undefined;
}

// Fields come from the owner's approval and, for another app's type, from what
// that app still shares. Unshared fields disappear from issued credentials.
async function resolve(db: DB, p: Principal, whole: string[], only?: string) {
  const entries = (p.app?.credential.access ?? []).flatMap((entry) =>
    'fields' in entry && (!only || entry.type === only) ? [entry] : [],
  );
  const declarations = await declaredTypes(db, p.zoneId, [
    ...whole,
    ...entries.map(({ type }) => type),
  ]);
  const granted = new Map<string, { fields: string[]; title?: string; start?: string }>();
  for (const { type, fields } of entries) {
    if (type.startsWith('tupa.')) {
      // Built-in event times also depend on status and prose, which this app
      // may not see. A dated answer therefore needs access to whole records.
      granted.set(type, { fields });
      continue;
    }
    const declared = declarations.get(type);
    const visible = fields.filter((name) => declared?.shares.includes(name));
    if (!declared || !visible.length) continue;
    const { title, start } = declared;
    granted.set(type, {
      fields: visible,
      ...(title && visible.includes(title) ? { title } : {}),
      ...(start && visible.includes(start) ? { start } : {}),
    });
  }
  return { granted, declarations };
}

export async function sharedFields(db: DB, p: Principal, type: string) {
  return (await resolve(db, p, [], type)).granted.get(type)?.fields;
}

export async function appView(db: DB, p: Principal): Promise<AppView> {
  const whole = p.app?.read ?? [];
  const { granted, declarations } = await resolve(db, p, whole);
  const wholeDates: string[] = [];
  for (const type of whole)
    if (eventTypes.includes(type) || declarations.get(type)?.start) wholeDates.push(type);
  return {
    whole,
    roles: [...granted].map(([type, { title, start }]) => [type, title, start]),
    types: [...whole, ...granted.keys()],
    anchors: [...granted].flatMap(([type, { fields }]) =>
      fields.map((name): [string, string] => [type, 'payload.' + name + ':']),
    ),
    dated: [...wholeDates, ...[...granted].flatMap(([type, { start }]) => (start ? [type] : []))],
    release(row) {
      if (whole.includes(row.type)) return row;
      const grant = granted.get(row.type);
      // A payload key may itself contain a colon. Accept only the exact
      // numbered anchor of an approved field, never a longer key.
      const name = /^payload\.([A-Za-z][\w-]*):\d+(?::tail)?$/.exec(row.anchor)?.[1];
      if (!grant || !name || !grant.fields.includes(name)) return;
      const { event, title } = JSON.parse(row.details) as {
        event?: { evidence: string };
        title?: string;
      };
      // Other parts of the index entry come from fields the app cannot see.
      const dated = grant.start && event;
      return {
        ...row,
        title: row.type,
        start: dated ? row.start : null,
        status: dated ? row.status : null,
        details: JSON.stringify({
          ...(grant.title && title ? { title } : {}),
          ...(dated
            ? {
                event: {
                  drivingTest: false,
                  source: 'field',
                  evidence: event.evidence,
                  timeZone: 'UTC',
                },
              }
            : {}),
          metadata: {},
          partial: false,
        }),
      };
    },
  };
}
