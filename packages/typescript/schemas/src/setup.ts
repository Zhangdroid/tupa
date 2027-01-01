import { z } from 'zod';

/** What anyone may know about a server before it has an owner. */
export const setupState = z.strictObject({
  /** No account exists yet. Creating the first one still needs the setup key or a ticket. */
  open: z.boolean(),
  /** A test server that its owner may erase at any time. */
  sandbox: z.boolean(),
});
export type SetupState = z.infer<typeof setupState>;

/** Lets one person create the first account. The setup link carries it. */
export const setupTicket = z.strictObject({
  ticket: z.string().regex(/^[0-9a-f]{64}$/),
  expires: z.int(),
});
export type SetupTicket = z.infer<typeof setupTicket>;

export const sandboxResetInput = z.strictObject({
  /** The setup key, for an operator without an account. The owner needs only a login. */
  bootstrap: z.string().min(1).max(1024).optional(),
});
