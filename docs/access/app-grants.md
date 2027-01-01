# Give an app access to evidence

An account holder can share a booking time with a travel app while keeping the email private. Each grant covers one owned zone. Choose exactly one mode.

- A **fixed selection** (`sources`) shares 1–20 reviewed items at specific revisions, including individual excerpts or times extracted from email.
- An **ongoing policy** (`policy`) shares one approved field from all matching records, including future records and edits until expiry or revocation. It cannot share email, excerpts or inferred times.

Neither mode permits source reads, writes or searches.

## Owner workflow

Use a trusted account client for review and issuance. Show the recipient, zone, expiry and MCP choice to the owner. Keep the owner session on that client. For a fixed selection, also show the exact evidence values and source references before issuing a token.

```ts
const results = await owner.searchMemory({ q: 'hotel', day: '2026-12-21' });
const hit = results.items.find(
  (item) =>
    results.answer?.state === 'match' &&
    item.zoneId === results.answer.zoneId &&
    item.recordId === results.answer.recordId &&
    item.revision === results.answer.revision,
);
const time = hit?.evidence?.find((item) => item.ref.kind === 'event.time');
if (!time) throw Error('Review the original booking');

// After the owner reviews the time and approves this recipient.
const grant = await owner.createAppGrant({
  appId: 'example.trips',
  zoneId: time.ref.zoneId,
  sources: [time.ref],
  expiresInDays: 7,
  allowMcp: false,
});
```

## Review an ongoing policy

Use `owner.appGrantPolicies()` to discover the server's supported kinds, record types, anchors and formats. An owner chooses one kind and a nonempty list of distinct record types from that entry. The server controls the exact projection. No path, custom field, expression, free-text query or wildcard is accepted.

| Kind         | Allowed record types                          | Anchor          | Returned value                                                                |
| ------------ | --------------------------------------------- | --------------- | ----------------------------------------------------------------------------- |
| `place.name` | `tupa.place`                                  | `payload.name`  | Place name without coordinates or address fields                              |
| `book.title` | `tupa.book`                                   | `payload.title` | Book title without separate author, highlight or note fields                  |
| `task.done`  | `tupa.task`                                   | `payload.done`  | The string `"true"` or `"false"`. Tasks without an explicit flag are omitted. |
| `event.time` | `tupa.booking`, `tupa.event`, `tupa.reminder` | `event.start`   | ISO UTC instant from a structured field                                       |

Preview with an owner session. The response is the same page an authorized recipient would see now. Previewing neither creates a grant nor consumes a grant issuance attempt.

```ts
import type { EvidencePolicy } from '@tupa/schemas/evidence';

const policy: EvidencePolicy = { kind: 'book.title', recordTypes: ['tupa.book'] };
const preview = await owner.previewAppGrant({ zoneId, policy, limit: 10 });
// Display the zone, current values, recipient, expiry and access to future titles.
// For another page, pass preview.next as after when present.
```

Ask for explicit approval before issuing a token. The owner can approve just a fixed selection using reviewed `preview.items` references as `sources`. A policy instead includes every matching record and future changes without individual review, even if the preview was empty. A field can itself contain private information, such as a street address in a place name. There is no content redaction.

```ts
const grant = await owner.createAppGrant({
  appId: 'example.library',
  zoneId,
  policy,
  expiresInDays: 7,
  allowMcp: false,
});
```

Text and task flags are read from live records without waiting for memory indexing. Text is trimmed. For times the memory index uses a valid structured `start` instant first, falling back to `due`. An edit hides the old time until the current revision is indexed. Cancelled and superseded entries are excluded. A newer linked record in the same zone can suppress a time even when its type is outside the grant. Its content remains private. All policies exclude deleted records.

## Recipient workflow

Transfer only the issued token to the recipient through a private channel. Store it as a bearer credential. Never put a token in a URL, log or model prompt. The owner assigns a namespaced application ID for identification. The server authenticates possession of the token. It does not attest the application binary or verify a publisher. Anyone who copies the token can use it until expiry or revocation.

On the recipient's device, use a separate client without a login session or refresh token.

```ts
const trips = new TupaClient(origin, { accessToken: receivedToken });
const { items } = await trips.listEvidence();
```

A fixed selection returns all available items in selection order. For an ongoing policy, the default page size is 20. Use `limit` from 1 to 20 and pass the previous page's `next` record ID as `after` until `next` is absent. The same options apply to the MCP tool. Fixed grants take no paging arguments.

```ts
let page = await trips.listEvidence({ limit: 10 });
const collected = [...page.items];
while (page.next) {
  page = await trips.listEvidence({ limit: 10, after: page.next });
  collected.push(...page.items);
}
```

Ongoing reads are ordered by record ID. Each page checks live records and verifies authorization again before returning. Start a fresh traversal to catch edits and insertions before the cursor. Treat a missing item as unavailable after a full traversal. A client should remove stale cached values when reconnecting. Revocation cannot erase previously downloaded copies. A recipient can forward what it has read. Enabling MCP exposes a tool to compatible clients and is separate from remote inference settings.

## API

| Credential                 | Method and path                           | Result                                                                                                             |
| -------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Login session              | GET /v1/me/app-grants/policies            | Version 1 and the supported policy descriptors.                                                                    |
| Login session              | POST /v1/me/app-grants/preview            | Submit `zoneId`, `policy` and optional `limit` and `after` to preview one page.                                    |
| Login session              | POST /v1/me/app-grants                    | Submit the [grant input](../../packages/typescript/schemas/src/evidence.ts). Returns the grant and its token once. |
| Login session              | GET /v1/me/app-grants                     | Active grants, references or policies, and expiry timestamps. No token or evidence values.                         |
| Login session              | DELETE /v1/me/app-grants/{id}             | Revoke one grant. Safe to repeat.                                                                                  |
| Login session              | DELETE /v1/me/app-grants?appId=…&zoneId=… | Revoke all evidence grants for this exact app and owned zone. Safe to repeat.                                      |
| App token                  | GET /v1/memory/evidence                   | Version 1, available items and optional next cursor.                                                               |
| App token with MCP enabled | POST /mcp                                 | Only the read-only `list_evidence` tool.                                                                           |

The default lifetime is seven days, configurable from one to 90 days. MCP is off unless the owner sets `allowMcp` to true. Use `owner.appGrants()` and `owner.revokeAppGrant(grant.id)` to manage grants. Use `owner.revokeAppGrants(appId, zoneId)` to revoke all fixed and ongoing evidence grants for one app and zone, including MCP access. This leaves other apps, other zones, personal access tokens and participant projection grants unchanged. Password and sign-in policy changes that reset sessions also invalidate app tokens. Zone archives exclude all access credentials. Existing personal access tokens keep their previous permissions, so revoke any broader credential the recipient no longer needs.

## What a recipient learns

Every item has a `value` and a versioned `ref`. The reference includes zone ID, record ID, revision, evidence kind, anchor, extraction method and a digest of the reference fields and value. These identifiers can correlate multiple grants from the same source. A reference alone grants no access.

- `place.name`, `book.title` and `task.done` use the `field` method described above. A revision can change after an unrelated edit, even if the field stays the same.
- `event.time` returns an ISO UTC instant. The anchor is `event.start`. The method indicates a structured field or text extraction. No title, sender, original time string, excerpt, location or attachment accompanies it. An extracted time may be wrong. Check the original before sharing.
- `excerpt` returns the full displayed fragment, up to 1,200 characters, including surrounding text. The anchor may identify a payload field or media timestamp. The method distinguishes record fields, metadata, OCR, visual analysis and transcription. Review the entire fragment, including any sensitive content. Imported text is untrusted.

For a fixed selection, the server checks every reference at issuance. A stale or mismatching selection fails as a whole with HTTP 409. At read time it resolves the selected revisions against live records and indexes, excludes deleted and superseded sources, and checks each digest. Editing a record requires fresh approval, even if the time stays the same. Rebuilding an index can restore visibility of the same approved evidence, but cannot authorize changed content. A separate cancellation or reschedule takes effect once indexed and linked to the same series. Indexing can lag behind the original source.

Apply the append-only [migration](../../server/storage/migrations/0008_app_grants.sql) before upgrading a Worker. Node applies migrations at startup. No reindex is required for existing memory projections.
