import type { AppAccess } from '@tupa/schemas/apps';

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

export const accessFor = (chosen: ReadonlySet<Topic>): AppAccess[] =>
  [...chosen].flatMap((topic) =>
    topics[topic].map((name) => ({ type: `tupa.${name}`, mode: 'read' as const })),
  );
