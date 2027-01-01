import { z } from 'zod';

/** Someone with an account on this server, as its administrator sees them. */
export const serverPerson = z.strictObject({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  /** Runs this server, and cannot be removed here. */
  admin: z.boolean(),
  createdAt: z.int(),
  /** Changes with the picture. `null` without one. */
  photo: z.string().nullable(),
  /** The face they chose, as in their settings. */
  face: z.string().nullable(),
  /** Files in their own zones. What they add to a zone of someone else counts for its owner. */
  bytes: z.int().nonnegative(),
  /** How many of their own zones other people are in. Those go when they go. */
  sharing: z.int().nonnegative(),
  /** Zones of the administrator that they are in, by when they joined. */
  zones: z.array(
    z.strictObject({ id: z.string(), title: z.string().nullable(), joinedAt: z.int() }),
  ),
  /** Zones of theirs that the administrator is in, and loses when they go. */
  losing: z.array(z.strictObject({ id: z.string(), title: z.string().nullable() })),
  /** The one whose invitation made the account. `null` if there was none, or they have left it. */
  through: z.string().nullable(),
  /** A removal that was interrupted. Removing them again finishes it. */
  leaving: z.boolean(),
});
export type ServerPerson = z.infer<typeof serverPerson>;
/** The administrator comes first, then the others, the newest first. */
export const serverPeople = z.strictObject({ items: z.array(serverPerson) });
