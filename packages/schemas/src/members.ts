import { z } from 'zod';
import { uuid } from './index';

/** What someone may do in a zone that belongs to another person on the same server. */
export const memberRole = z.enum(['view', 'edit']);
export type MemberRole = z.infer<typeof memberRole>;

export const inviteSecret = z.string().regex(/^[0-9a-f]{64}$/);

export const zoneInviteInput = z.strictObject({
  role: memberRole.default('edit'),
  /** What people read before they join, such as the name of the trip. */
  label: z.string().trim().min(1).max(120),
  /** The path of the app that shows the zone, such as `trip`. */
  app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  /** The record that stands for the whole zone. Members can never delete it. */
  recordId: uuid,
  days: z.int().min(1).max(30).default(7),
});
export type ZoneInviteInput = z.input<typeof zoneInviteInput>;

const invite = {
  id: uuid,
  role: memberRole,
  label: z.string(),
  app: z.string(),
  expires: z.int(),
};
export const zoneInvites = z.strictObject({
  items: z.array(z.strictObject({ ...invite, joined: z.int().nonnegative() })),
});
export type ZoneInvite = z.infer<typeof zoneInvites>['items'][number];
/** The link is shown once. The server keeps only a digest of its secret. */
export const createdZoneInvite = z.strictObject({ ...invite, link: z.string() });
export type CreatedZoneInvite = z.infer<typeof createdZoneInvite>;

export const joinInput = z.strictObject({ secret: inviteSecret });
export const joinPreview = z.strictObject({
  label: z.string(),
  app: z.string(),
  role: memberRole,
  expires: z.int(),
  inviter: z.strictObject({ name: z.string() }),
  /** Whether someone without an account on this server can make one with the link. */
  newAccounts: z.boolean(),
});
export type JoinPreview = z.infer<typeof joinPreview>;
export const joined = z.strictObject({
  zoneId: uuid,
  app: z.string(),
  role: z.enum(['owner', ...memberRole.options]),
});
export type Joined = z.infer<typeof joined>;

export const zoneMember = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** Changes with the picture. `null` without one. */
  photo: z.string().nullable(),
  role: z.enum(['owner', ...memberRole.options]),
});
export type ZoneMember = z.infer<typeof zoneMember>;
/** The owner comes first, then the others in the order they joined. */
export const zoneMembers = z.strictObject({ items: z.array(zoneMember) });
export const memberRoleInput = z.strictObject({ role: memberRole });

/** Zones of other people in a list of records, by the ID of the zone. */
export const joinedZones = z.record(
  z.string(),
  z.strictObject({ role: memberRole, owner: z.strictObject({ name: z.string() }) }),
);
export type JoinedZones = z.infer<typeof joinedZones>;
