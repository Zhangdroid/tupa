import { z } from 'zod';
import { uuid } from './index';
import { appCredential, appCredentialInput, appTools } from './apps';

const loopback = ['localhost', '127.0.0.1', '[::1]'];
export function isLoopback(uri: string) {
  const { protocol, hostname } = new URL(uri);
  return protocol === 'http:' && loopback.includes(hostname);
}

// OAuth 2.1 and MCP allow HTTPS, or plain HTTP to a program on the same device.
export const redirectUri = z
  .string()
  .max(512)
  .refine((value) => {
    // Reject what a URL parser would silently repair, so that every party
    // compares and displays the same address.
    if (!/^https?:\/\/[\x21-\x7e]+$/.test(value) || /[#\\]/.test(value)) return false;
    const url = URL.parse(value);
    return (
      !!url &&
      !url.username &&
      !url.password &&
      (url.protocol === 'https:' || loopback.includes(url.hostname))
    );
  });

// Names come from the client and are not verified. Remove control and
// bidirectional characters that could disguise them on an approval page.
export const clientName = z
  .string()
  .max(256)
  .transform((name) =>
    name
      .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
      .trim()
      .slice(0, 80),
  );

/** The query of an OAuth authorization request, as the approval page received it. */
export const connectionRequest = z.object({
  response_type: z.literal('code'),
  client_id: z.string().min(1).max(8192),
  redirect_uri: redirectUri,
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(4096).optional(),
  resource: z.string().max(512).optional(),
  scope: z.string().max(1024).optional(),
});
export type ConnectionRequest = z.input<typeof connectionRequest>;

export const connectionPreviewInput = z.strictObject({ request: connectionRequest });
export const connectionPreview = z.strictObject({
  version: z.literal(1),
  // The groups and access history use this ID. It is derived from the address
  // that receives the approval, never from the name the client claims.
  appId: appCredential.shape.appId,
  clientName: z.string(),
  redirectHost: z.string(),
  // Any program on the owner's device could be asking. Show an extra warning.
  local: z.boolean(),
  denyUrl: z.url(),
});
export type ConnectionPreview = z.infer<typeof connectionPreview>;

/** What the owner lets an AI client do. All of it is named, so nothing keeps an older choice by accident. */
const allowed = appCredentialInput
  .pick({ access: true, allowMemory: true })
  .extend({ apps: appTools.default([]) });
type Allowed = z.output<typeof allowed>;
// Single records are only read. Writing goes through the tools of an app,
// which show every change before it is saved.
const readsRecords = ({ access }: Allowed) =>
  access.every((entry) => !('mode' in entry) || entry.mode === 'read');
const allowsSomething = ({ access, apps }: Allowed) => access.length + apps.length > 0;
const atAccess = { path: ['access'] };

export const connectionApproval = allowed
  .extend({
    zoneId: appCredentialInput.shape.zoneId,
    request: connectionRequest,
    /** `null` keeps the connection until the owner ends it. */
    expiresInDays: z.int().min(1).max(366).nullable().default(30),
  })
  .refine(readsRecords, atAccess)
  .refine(allowsSomething, atAccess);
export type ConnectionApprovalInput = z.input<typeof connectionApproval>;
/** Replaces what a connected AI client may do. It keeps its sign-in and the day it ends. */
export const connectionChange = allowed
  .refine(readsRecords, atAccess)
  .refine(allowsSomething, atAccess);
export type ConnectionChangeInput = z.input<typeof connectionChange>;
export const connectionApproved = z.strictObject({
  version: z.literal(1),
  id: uuid,
  redirectUrl: z.url(),
});
