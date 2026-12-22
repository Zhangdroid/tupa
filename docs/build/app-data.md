# Give an app its own record types

Any app can store new kinds of records without a server change. Install a declaration to tell the server what those records mean, what other apps may ask for, and which fields AI may suggest editing. A declaration is data. It contains no code and grants no access by itself.

## Declare the app

```ts
await owner.installApp({
  version: 2,
  appId: 'example.piano',
  types: {
    'example.piano.practice': {
      fields: {
        piece: { type: 'text', required: true },
        minutes: { type: 'integer' },
        playedAt: { type: 'datetime' },
        reflection: { type: 'text' },
      },
      title: 'piece',
      start: 'playedAt',
      timeZone: 'zone',
      shares: ['piece', 'minutes'],
      suggests: ['minutes'],
      memory: 'reflection',
    },
  },
  access: [{ type: 'tupa.task', mode: 'read' }],
});
```

This sends `PUT /v1/me/apps/{appId}` with the owner's login session. Repeat it to update the declaration. `client.apps()` lists installed declarations and `client.uninstallApp(appId)` removes one.

| Field      | Meaning                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| `types`    | The app's own record types. Each name starts with the app ID and a dot.                                             |
| `title`    | The field shown as the record's title in memory search.                                                             |
| `start`    | The field that says when it happened, an ISO time with an offset. Dated questions use it.                           |
| `timeZone` | A field holding an IANA time zone. The host's time zone applies without one.                                        |
| `shares`   | Fields another app may ask the owner to read. Everything else stays private.                                        |
| `suggests` | Fields an AI may propose changing through [owner-reviewed edits](../memory/proposals.md).                           |
| `memory`   | Text field eligible for [local capture](../memory/memory-review.md#automatic-personal-memory) after owner approval. |
| `access`   | Types from elsewhere this app would like to use. The owner decides when issuing a credential.                       |

Field names are top-level payload keys. All roles are optional. An app ID cannot start with `tupa.` or sit inside another installed app's namespace.

Changing `title`, `start` or `timeZone` immediately removes outdated search entries and schedules a rebuild for that type. Search can temporarily omit these records. The simple timeline sorts by `start` for records written after the declaration was installed.

This format is separate from the [version 1 manifest](app-manifests.md), which describes built-in capabilities and is only checked locally.

## Check a record before sync

Use optional `fields` in the same declaration as the app's `shared/types.json`.
Each type can check up to 64 named keys. Supported scalar types are `text`,
`integer` (safe integer), `number`, `boolean`, `date` (ISO calendar date),
`datetime` (ISO with offset) and `uuid` (UUIDv7). Required means present.
Null is not a scalar of these types. Undeclared keys round-trip unchanged.
Declaring a field grants no access. For domain rules such as balancing a
purchase, use the domain APIs.

The server checks the merged payload for writes, sync and approved changes.
An invalid write returns HTTP 422 with `invalid_app_fields`. Adding a rule
leaves historical rows readable and unrelated edits possible. Unchanged
legacy values and portable snapshot restores are preserved. A new field
rule applies when the field is next changed. A full manifest update replaces
the previous one, so ship the same declaration to all clients.

Pass the same map as the fourth argument to `new OfflineReplica(db, scope,
provider, types)` to reject invalid edits before queuing them. For a form,
`invalidAppFields(types[type], payload, previousPayload)` from
`@tupa/schemas/apps` returns the offending field names. A server rejection
keeps the pending edit across restarts. For a single rejected creation,
show `replica.previewCorrection(id, replacement)` for review, then call
`replica.correctRejected(plan, { confirm: true, op: plan.op })` and sync again.
The original remains available via `correctedEdits(id)`. For a confirmed
record, inspect pending edits and the current server revision before
`replaceReviewed`. Never clear the outbox on rejection.

## Upgrade a declaration

`version: 2` describes the declaration format. Opt into a separate positive
integer `revision` for one installed app. After that, each changed declaration
requires a larger revision. Equivalent retries in any object-key order are safe.
An older revision, missing revision or different content at the same revision
returns HTTP 409. Unversioned apps keep their existing update behavior until
they opt in. Uninstalling ends the revision history and leaves the records.

```ts
await owner.installApp({
  appId: 'app.seeds',
  version: 2,
  revision: 3,
  types: {
    'app.seeds.item': {
      fields: { archived: { type: 'boolean', required: true, initial: false } },
    },
  },
});

// After reviewing the revision, its initial values and the zone's readers.
const { scanned, changed } = await owner.migrateApp('app.seeds', {
  revision: 3,
  zoneId,
  confirm: true,
});
```

Keep previous types, typed fields, field types and initial values. Give new
required fields on an existing type an `initial` value. Incompatible upgrades
return HTTP 422. Publish a new key or type for conversions. Initial values
must match the declared scalar type, are limited to required fields, and
exclude UUIDs, the capture source and reserved payload keys such as
`assetId`. Never put secrets or inferred personal facts in an initial value.
The server fills missing keys on new writes, including older offline clients.
Installing a declaration never rewrites historical records.

For historical data, the SDK runs bounded atomic pages through
`POST /v1/me/apps/{appId}/migrate` with the owner's session. To control
progress call `migrateAppPage` and pass `next` as `after`. Each changed
record enters the normal sync feed and search. A backfill preserves existing
personal memory claims and never queues old records for new AI capture.
Existing values, explicitly unset fields and tombstones remain untouched.
Defaults have the lowest field clock so pending offline values win. A racing
edit aborts its page with HTTP 409. Verify the revision and resume, or replay
from the start. Replays skip completed records.

Send `revision` at the top level on every installing client. For the
`test-types` command set `tupa.revision` in package.json to the same number.
Clients still sending only `shared/types.json` in an unversioned manifest
can continue using their existing permissions but cannot replace the upgrade.

## Let the assistant propose a new record

Add `creates` only to a type that can be created from simple scalar values.
For a generated single-list app, use its real directory record type.

```json
{
  "app.herbs.list": {},
  "app.herbs.item": {
    "title": "title",
    "fields": {
      "title": { "type": "text", "required": true },
      "pots": { "type": "integer" }
    },
    "creates": {
      "label": "Herbs",
      "directory": "app.herbs.list",
      "fields": ["title", "pots"]
    }
  }
}
```

When TypeScript imports JSON, it infers a general string for a field's type.
Parse the shared declaration at the boundary so that Web receives the
validated literal types used by the SDK.

```ts
import { appDeclaration } from '@tupa/schemas/apps';
import declared from '../../shared/types.json';

export const types = appDeclaration.parse({
  version: 2,
  appId: 'app.herbs',
  types: declared,
}).types;
```

The signed-in assistant discovers templates on demand, even before a first
record exists. It can propose a single entry with up to eight declared fields.
Include a required text title and all required keys. UUID references, nested
values and strings longer than 512 characters are excluded. The label and
field names go to the chosen assistant model when it requests templates.
No extra MCP or app credential access follows from this declaration.

A person reviews the proposed values before saving. The server chooses
the oldest live list, matching the app's offline rule. A first save creates
the list and entry together. The directory must be another type in the same
declaration that accepts an empty payload and has no creation template.
Without `directory`, the destination is the account's Personal zone.
Use domain-specific tools for multi-list apps, guest-shared zones and money.

A changed template, newly shared list or competing first list blocks a stale
approval. Request a fresh proposal. Repeating approval is safe. Undo preserves
later edits and refuses to remove a list that now holds other entries.

## Issue a credential

```ts
const grant = await owner.createAppCredential('example.piano', {
  zoneId,
  access: [{ type: 'tupa.task', mode: 'read' }],
  expiresInDays: 30,
});
const app = new TupaClient(origin, { accessToken: grant.token });
```

Show the owner the zone, the app's types and each entry in `access` first. The credential covers one zone. It can read and write the app's own types. An omitted `access` entry is not granted, and an entry the app never declared is rejected with HTTP 422.

There are two kinds of access to other types:

- `mode: 'read'` or `mode: 'write'` covers whole records of a built-in type such as `tupa.task`.
- `fields: [...]` covers only those fields. This is the only choice for another app's type.

The app can use these routes, always limited to the types above: `records`, `records/{id}` with its history and restore, `search`, `timeline`, `sync`, `sync/watch`, `app`, `app/shared`, and the memory or direct attachment routes when allowed. Every other route returns HTTP 403. A record of another type returns HTTP 404, the same as a missing one. The credential works with `OfflineReplica`; use `client.appIdentity()` (`GET /v1/app`) to obtain its account and zone.

Types with their own approval rules stay out of reach: relations, participants, purchases, repayments, selected visits and highlights, and private view notes.

## Attach a photo, recording or document

An attachment belongs to a record in one zone. Use one file per record.
For a collection, give each file a record and store its parent ID in the
payload. Declare attachment support for the file type, then ask the owner
to approve those specific types in the credential.

```ts
const type = 'example.album.file';
await owner.installApp({
  version: 2,
  appId: 'example.album',
  types: { [type]: { attachments: true, title: 'name' } },
});
const grant = await owner.createAppCredential('example.album', {
  zoneId,
  assetTypes: [type],
});

// Use an OfflineReplica scoped to the approved app credential.
const photo = await replica.createWithAsset(type, { name: 'Lake', mime: 'image/jpeg' }, jpeg);
await replica.createWithAsset(type, { name: 'Birds', mime: 'audio/mpeg' }, audio);
await replica.createWithAsset(type, { name: 'Map', mime: 'application/pdf' }, pdf);
await replica.sync();
const bytes = await app.download(String(photo.payload.assetId));
```

The replica persists each file and pending edit together. On sync it uploads
the bytes before publishing the record. Direct clients can also use
`PUT /v1/assets/{sha256}` with up to 32 MiB, then write the lowercase digest
in `payload.assetId`. The server checks the full bytes even for duplicates.
Treat `mime` and `name` as untrusted metadata. Files on custom records
are opaque. Uploading grants no AI extraction or memory permission.

`GET /v1/assets/{sha256}` needs three things at once. The current credential
and declaration must permit the record type, this installation must have
uploaded the bytes for that type in this zone, and a live record of that
type must reference them. An owner upload or a shared digest alone gives
no access. An app cannot list the zone's files, use multipart or public links,
or delete stored bytes. Removing `attachments` or uninstalling discards
upload proofs. Existing records and bytes stay with the owner. A fresh
installation has to supply the bytes again.

## Allow memory search or an AI agent

Two switches on the credential are off by default. Ask the owner about each one separately.

- `allowMemory: true` permits `searchMemory` and `appMemories` (`GET /v1/app/memories`). Search covers the approved types and fields, including text a local model read in their photos and recordings. `appMemories` lists facts extracted from the app's own types and built-in types approved with `mode`. Field-only sharing never includes claims.
- `allowMcp: true` permits read-only [MCP tools](../memory/cloud-mcp.md#give-an-ai-assistant-limited-access) for an AI agent.

A denied switch returns HTTP 403. If a publishing app withdraws a field during search or a shared read, the server withholds that result.

## Read another app's shared fields

```ts
const page = await fitness.sharedRecords('example.piano.practice');
// { fields: ['minutes'], items: [{ id, createdAt, values: { minutes: 40 } }], ... }
```

`GET /v1/app/shared?type=...` returns live records, including ones created after approval. It releases a field only if the owner approved it and the publishing app still lists it in `shares`. Removing it from `shares`, or uninstalling that app, stops the access immediately. Pass `next` as `after` for the following page. Each read appears in the [access history](../access/access-audit.md).

A credential keeps the approval it was issued with. Updating a declaration never widens it.

## Revoke or uninstall

App credentials appear in the [authorization inventory](../access/authorizations.md) with kind `app`. Revoke one with `client.revokeAppCredential(appId, id)`, or every credential for the app with `client.revokeApplication(appId)`. Uninstalling removes the declaration and its app credentials. Records stay with the owner. Evidence, projection and proposal grants under the same app ID are separate, so use `revokeApplication` to remove those too.
