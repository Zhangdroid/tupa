import { z } from 'zod';
import { kind, time, uuid } from './index';
import { revokeAppGrantsInput } from './evidence';
import { isFinancial } from './finance';
import { linkedFact } from './selected';

// A top-level payload key. Never a path, so a name cannot reach nested data.
export const fieldName = z
  .string()
  .max(128)
  .regex(/^[A-Za-z][\w-]*$/)
  .refine((name) => !Object.hasOwn(Object.prototype, name) && name !== 'prototype');
const names = (max: number) =>
  z
    .array(fieldName)
    .max(max)
    .refine((values) => new Set(values).size === values.length);

export const scalars = {
  text: z.string(),
  number: z.number(),
  integer: z.int(),
  boolean: z.boolean(),
  date: z.iso.date(),
  datetime: time,
  uuid,
};

const fieldRule = z
  .strictObject({
    type: z.enum(['text', 'number', 'integer', 'boolean', 'date', 'datetime', 'uuid']),
    required: z.boolean().optional(),
    initial: z.union([z.string().max(256), z.number(), z.boolean()]).optional(),
  })
  .refine(
    ({ initial, required, type }) =>
      initial === undefined ||
      (required && type !== 'uuid' && scalars[type].safeParse(initial).success),
  );
export const recordTypeDeclaration = z
  .strictObject({
    fields: z
      .record(fieldName, fieldRule)
      .refine((rules) => Object.keys(rules).length <= 64)
      .optional(),
    // Roles tell the server how to read an otherwise opaque payload.
    title: fieldName.optional(),
    start: fieldName.optional(),
    timeZone: fieldName.optional(),
    // Eligible source for a separately confirmed local capture rule.
    memory: fieldName.optional(),
    // Direct attachments are separate from access to any text or AI.
    attachments: z.literal(true).optional(),
    // Creating a personal record is separate from suggesting edits to existing records.
    creates: z
      .strictObject({
        label: z.string().trim().min(1).max(80),
        directory: kind.optional(),
        fields: names(8).min(1),
      })
      .optional(),
    // Fields other apps may ask the owner for, and fields AI may suggest editing.
    shares: names(32).default([]),
    // Scalar fields for an explicitly selected participant, with a separate grant.
    projects: names(8).min(1).optional(),
    suggests: names(8).default([]),
  })
  .refine(({ fields, memory }) =>
    Object.entries(fields ?? {}).every(
      ([key, rule]) =>
        rule.initial === undefined ||
        (key !== memory && !['assetId', 'location', 'tags', 'occurredAt'].includes(key)),
    ),
  )
  .refine(
    ({ projects, fields, shares, suggests }) =>
      !projects ||
      (!!fields &&
        !fields.personalSelectionV1 &&
        !shares.includes('personalSelectionV1') &&
        !suggests.includes('personalSelectionV1') &&
        projects.every(
          (key) => fields[key] && fields[key].type !== 'uuid' && fields[key].initial === undefined,
        )),
    { path: ['projects'] },
  )
  .refine(
    ({ creates, fields, title }) =>
      !creates ||
      !!(
        fields &&
        title &&
        creates.fields.includes(title) &&
        fields[title]?.required &&
        creates.fields.every((key) => fields[key] && fields[key].type !== 'uuid') &&
        Object.entries(fields).every(
          ([key, rule]) => !rule.required || creates.fields.includes(key),
        )
      ),
  )
  .refine(
    ({ fields, title, start, timeZone, memory }) =>
      !fields ||
      ([title, timeZone, memory].every(
        (name) => !name || !fields[name] || fields[name].type === 'text',
      ) &&
        (!start || !fields[start] || fields[start].type === 'datetime')),
  );

export type RecordTypeDeclaration = z.output<typeof recordTypeDeclaration>;

// Validate the merged payload. Adding a rule must leave unrelated edits to
// older records possible. Unknown extension fields always round-trip.
export function invalidAppFields(
  declaration: z.input<typeof recordTypeDeclaration>,
  payload: Record<string, unknown>,
  previous?: Record<string, unknown>,
): string[] {
  return Object.entries(declaration.fields ?? {}).flatMap(([key, rule]) => {
    const value = payload[key];
    if (previous && previous[key] === value) return [];
    if (!previous && value === undefined && rule.initial !== undefined) return [];
    if (value === undefined ? !rule.required : scalars[rule.type].safeParse(value).success)
      return [];
    return [key];
  });
}

// These types carry rules that a type-level permission cannot express.
export function restrictedType(type: string) {
  return (
    type === 'tupa.relation' ||
    type === 'tupa.projectionNote' ||
    type === 'tupa.participant' ||
    isFinancial(type) ||
    !!linkedFact(type)
  );
}
const target = kind.refine((type) => !restrictedType(type));
export const appAccess = z.union([
  // Whole records are available for built-in types only. Another app's private
  // fields stay private unless that app declares them in shares.
  z.strictObject({
    type: target.refine((type) => type.startsWith('tupa.')),
    mode: z.enum(['read', 'write']),
  }),
  z.strictObject({ type: target, fields: names(32).min(1) }),
]);
export type AppAccess = z.infer<typeof appAccess>;
const accessList = z
  .array(appAccess)
  .max(32)
  .refine((list) => new Set(list.map(({ type }) => type)).size === list.length);

// Tools of an app, such as Trip, for an assistant. They reach every space of that
// app and nothing else. With write, the assistant may also save what it proposed.
export const appTools = z
  .array(
    z.strictObject({
      app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
      mode: z.enum(['read', 'write']),
    }),
  )
  .max(32)
  .refine((list) => new Set(list.map(({ app }) => app)).size === list.length);
export type AppTools = z.infer<typeof appTools>;

export const appId = revokeAppGrantsInput.shape.appId;
export const appDeclaration = z
  .strictObject({
    version: z.literal(2),
    revision: z.int().positive().optional(),
    appId: appId.refine((id) => !id.startsWith('tupa.')),
    types: z
      .record(kind, recordTypeDeclaration)
      .refine((types) => Object.keys(types).length <= 32)
      .default({}),
    access: accessList.default([]),
  })
  .refine(
    ({ types }) =>
      Object.entries(types).every(([type, spec]) => {
        const header = spec.creates?.directory;
        if (!header) return true;
        const target = types[header];
        return (
          type !== header &&
          target &&
          !target.creates &&
          !Object.values(target.fields ?? {}).some((rule) => rule.required)
        );
      }),
    { path: ['types'] },
  )
  .refine(
    ({ revision, types }) =>
      revision !== undefined ||
      Object.values(types).every((spec) =>
        Object.values(spec.fields ?? {}).every((field) => field.initial === undefined),
      ),
  )
  .refine(({ types, access }) => Object.keys(types).length + access.length > 0)
  .refine(({ appId, types }) => Object.keys(types).every((type) => type.startsWith(appId + '.')), {
    path: ['types'],
  })
  .refine(({ types, access }) => access.every(({ type }) => !Object.hasOwn(types, type)), {
    path: ['access'],
  });
export type AppDeclarationInput = z.input<typeof appDeclaration>;
export type AppDeclaration = z.output<typeof appDeclaration>;

/** Validate the shared types.json identically in the server CLI and in offline clients. */
export function localAppDeclaration(path: string, types: unknown, revision?: unknown) {
  return appDeclaration.parse({ version: 2, appId: 'app.' + path, types, revision });
}

export const appMigrationInput = z.strictObject({
  revision: z.int().positive(),
  zoneId: uuid,
  after: uuid.optional(),
  confirm: z.literal(true),
});
export type AppMigrationInput = z.input<typeof appMigrationInput>;
export const appMigrationPage = z.strictObject({
  revision: z.int().positive(),
  zoneId: uuid,
  scanned: z.int().nonnegative(),
  changed: z.int().nonnegative(),
  next: uuid.optional(),
});

export const installedApp = z.strictObject({
  manifest: appDeclaration,
  installedAt: z.int(),
  updatedAt: z.int(),
});
export type InstalledApp = z.infer<typeof installedApp>;
export const installedApps = z.strictObject({
  version: z.literal(1),
  items: z.array(installedApp),
});

const assetTypes = z
  .array(kind)
  .min(1)
  .max(32)
  .refine((types) => new Set(types).size === types.length)
  .optional();

// Omitted access is never implied by installing an app. The owner lists it.
export const appCredentialInput = z.strictObject({
  assetTypes,
  zoneId: uuid,
  access: accessList.default([]),
  // Search by meaning over permitted data, including text a local model read in
  // its media, plus facts extracted from it. Off unless the owner chooses it.
  allowMemory: z.boolean().default(false),
  // Read-only MCP tools for an AI agent. Also off by default.
  allowMcp: z.boolean().default(false),
  expiresInDays: z.int().min(1).max(90).default(30),
});
export type AppCredentialInput = z.input<typeof appCredentialInput>;
export const appCredential = z.strictObject({
  assetTypes,
  id: uuid,
  appId,
  zoneId: uuid,
  types: z.array(kind).max(32),
  access: accessList,
  // Credentials issued before these switches existed have neither.
  allowMemory: z.boolean().default(false),
  allowMcp: z.boolean().default(false),
  // Only an AI client that connected through OAuth can have these.
  apps: appTools.optional(),
  // Present when an AI client connected through OAuth. Works only over MCP.
  connection: z
    .strictObject({ clientId: z.string(), clientName: z.string(), redirectHost: z.string() })
    .optional(),
  createdAt: z.int(),
  expiresAt: z.int(),
});
export type AppCredential = z.infer<typeof appCredential>;
export const issuedAppCredential = appCredential.extend({ token: z.string() });
export const appIdentity = appCredential.extend({ version: z.literal(1), accountId: uuid });
export type AppIdentity = z.infer<typeof appIdentity>;

// A credential keeps the approval it was issued with. Updating a declaration
// can narrow what other apps share, but never widens an issued credential.
export function includesAccess(requested: AppAccess[], approved: AppAccess) {
  return requested.some((entry) => {
    if (entry.type !== approved.type) return false;
    if ('mode' in entry)
      return 'mode' in approved && (approved.mode === 'read' || entry.mode === 'write');
    return 'fields' in approved && approved.fields.every((name) => entry.fields.includes(name));
  });
}

export const sharedQuery = z.strictObject({
  type: kind,
  after: uuid.optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d?$|^100$/)
    .pipe(z.coerce.number<string>())
    .optional(),
});
export const sharedPage = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  type: kind,
  fields: z.array(fieldName),
  items: z
    .array(z.strictObject({ id: uuid, createdAt: time, values: z.record(fieldName, z.json()) }))
    .max(100),
  next: uuid.optional(),
});
export type SharedPage = z.infer<typeof sharedPage>;

export const appMemoryQuery = sharedQuery.omit({ type: true });
// Facts a local model extracted earlier. The quote and revision identify the
// exact source, so an agent can check a claim before relying on it.
export const appMemoryPage = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  items: z
    .array(
      z.strictObject({
        id: uuid,
        type: kind,
        recordId: uuid,
        revision: uuid,
        claim: z.string(),
        quote: z.string(),
        savedAt: z.int(),
        origin: z.literal('ai'),
      }),
    )
    .max(100),
  next: uuid.optional(),
});
export type AppMemoryPage = z.infer<typeof appMemoryPage>;
