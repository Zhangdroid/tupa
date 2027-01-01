import type { NamedGrant } from '@tupa/schemas/authorizations';
import type { AppAccess } from '@tupa/schemas/apps';
import type { ConnectionChangeInput } from '@tupa/schemas/connections';

/**
 * What an assistant may read outside an app with its own tools, in the words of a person. The page names every
 * record type of a topic, because the approval covers all of them. Purchases
 * and links between records follow stricter rules and cannot be shared here.
 */
export const topics = {
  plans: ['trip', 'booking', 'event', 'place', 'location'],
  tasks: ['task', 'reminder'],
  notes: ['note', 'document', 'bookmark', 'book'],
  people: ['person', 'organization', 'contact'],
  media: ['photo', 'video', 'audio'],
  messages: ['email', 'conversation', 'message'],
  fitness: ['workout', 'exercise'],
} as const;
export type Topic = keyof typeof topics;
const allTopics = Object.keys(topics) as Topic[];

/** One line of the choice. An app with its own tools can be edited, a topic only be read. */
export type Part = 'trip' | Topic;
export const parts: readonly Part[] = ['trip', ...allTopics];
export type Mode = 'none' | 'read' | 'write';
export const canWrite = (part: Part) => part === 'trip';

export interface Choice {
  modes: Readonly<Record<Part, Mode>>;
  /** Whether it may search the topics by meaning. */
  memory: boolean;
  /**
   * What it has of a topic where it has not all of it, because the topic was smaller when it was let
   * in. It stays like that until someone touches the topic, so saving never opens more by itself.
   */
  held?: Readonly<Partial<Record<Part, readonly AppAccess[]>>>;
}
export const nothing: Choice = {
  modes: Object.fromEntries(parts.map((part) => [part, 'none'])) as Record<Part, Mode>,
  memory: false,
};

export const readsTopics = ({ modes }: Choice) =>
  allTopics.some((topic) => modes[topic] !== 'none');
export const isEmpty = ({ modes }: Choice) => parts.every((part) => modes[part] === 'none');

/**
 * Whether every one of these parts has this mode. A part that can only be read counts as edited once
 * it is read: more than that nobody can give.
 */
export const hasAll = (
  { modes, held }: Choice,
  mode: 'read' | 'write',
  of: readonly Part[] = parts,
) =>
  of.every((part) =>
    mode === 'write' && canWrite(part)
      ? modes[part] === 'write'
      : modes[part] !== 'none' && !held?.[part],
  );

/** Whether it has something of these parts, but not all of it. */
export const hasSome = (choice: Choice, mode: 'read' | 'write', of: readonly Part[] = parts) =>
  !hasAll(choice, mode, of) &&
  of.some((part) =>
    mode === 'write' ? choice.modes[part] === 'write' : choice.modes[part] !== 'none',
  );

/** What someone changed, to say it back. A part that it had a piece of counts as had. */
export function changed(before: Choice, after: Choice) {
  const is = (choice: Choice, part: Part) => choice.modes[part] !== 'none';
  return {
    given: parts.filter((part) => !is(before, part) && is(after, part)),
    taken: parts.filter((part) => is(before, part) && !is(after, part)),
    /** It may still read what it could edit. */
    readOnly: parts.some((part) => before.modes[part] === 'write' && after.modes[part] === 'read'),
  };
}

/** Gives or takes a mode. Whatever may edit may also read, so the two go together. */
export function give(
  choice: Choice,
  mode: 'read' | 'write',
  on: boolean,
  to: readonly Part[] = parts,
): Choice {
  const modes = { ...choice.modes };
  for (const part of to)
    if (!on) modes[part] = mode === 'read' || modes[part] === 'none' ? 'none' : 'read';
    else if (mode === 'write' && canWrite(part)) modes[part] = 'write';
    else if (modes[part] === 'none') modes[part] = 'read';
  const next = { ...choice, modes };
  const held = Object.fromEntries(
    Object.entries(choice.held ?? {}).filter(([part]) => !to.some((one) => one === part)),
  );
  // With everything comes the search, which is a choice of its own afterwards.
  const memory = on && to.length === parts.length ? true : choice.memory;
  return {
    modes,
    memory: memory && readsTopics(next),
    ...(Object.keys(held).length > 0 && { held }),
  };
}

/** What the server is asked to allow. */
export const allowedBy = ({ modes, memory, held }: Choice) =>
  ({
    access: allTopics
      .filter((topic) => modes[topic] !== 'none')
      .flatMap(
        (topic) =>
          held?.[topic] ??
          topics[topic].map((name): AppAccess => ({ type: `tupa.${name}`, mode: 'read' })),
      ),
    apps: modes.trip === 'none' ? [] : [{ app: 'trip', mode: modes.trip }],
    allowMemory: memory,
  }) satisfies ConnectionChangeInput;

/** The other way around: what a connected assistant may do now, over all of its connections. */
export function choiceOf(grants: readonly NamedGrant[]): Choice {
  let choice = nothing;
  const given: AppAccess[] = [];
  for (const grant of grants) {
    if (grant.kind !== 'app' || !grant.connection) continue;
    const { access, apps = [], allowMemory } = grant;
    const types = new Set(access.map(({ type }) => type));
    const open = allTopics.filter((topic) =>
      topics[topic].some((name) => types.has(`tupa.${name}`)),
    );
    const trip = apps.find(({ app }) => app === 'trip');
    given.push(...access);
    if (open.length) choice = give(choice, 'read', true, open);
    if (trip) choice = give(choice, trip.mode, true, ['trip']);
    if (allowMemory) choice = { ...choice, memory: true };
  }
  const held: Partial<Record<Part, AppAccess[]>> = {};
  for (const topic of allTopics) {
    if (choice.modes[topic] === 'none') continue;
    const has = topics[topic].flatMap((name): AppAccess[] => {
      const same = given.filter(({ type }) => type === `tupa.${name}`);
      const whole = same.find((entry) => 'mode' in entry);
      if (whole) return [{ type: whole.type, mode: 'read' }];
      const fields = same.flatMap((entry) => ('fields' in entry ? entry.fields : []));
      return fields.length ? [{ type: `tupa.${name}`, fields: [...new Set(fields)] }] : [];
    });
    if (has.length < topics[topic].length || has.some((entry) => 'fields' in entry))
      held[topic] = has;
  }
  return Object.keys(held).length ? { ...choice, held } : choice;
}
