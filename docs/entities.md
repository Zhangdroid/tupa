# Shared entities and directed links

Use the ordinary record, sync, history and archive APIs. Keep an entity's identity stable by reusing its zone and record ID. Names and aliases are search hints. Two people can have the same name. An address book entry stays a separate contact until explicitly linked to a person.

| Record type         | Required fields                | Optional fields inside `entityV1` |
| ------------------- | ------------------------------ | --------------------------------- |
| `tupa.person`       | `name`                         | `givenName`, `familyName`         |
| `tupa.organization` | `name`                         | `legalName`                       |
| `tupa.place`        | `name`                         | `address`                         |
| `tupa.event`        | `title`, ISO timestamp `start` | `description`                     |

All four profiles accept `aliases`, an array of nonblank strings. Existing top-level `location` on places and `end` on events remain valid. The optional profile is a single field for conflict resolution. Preserve unknown fields when updating it. Inspect `GET /v1/schemas/{type}` for field schemas.

Create a `tupa.relation` in the same zone with `from`, `to`, `kind` and `origin`. Use the full kind including the prefix. The server checks endpoint types on writes, including sync and restore. Restore endpoints first. Unrelated existing kinds continue to work.

| Kind                       | From                         | To                       |
| -------------------------- | ---------------------------- | ------------------------ |
| `tupa.entity.v1.mentions`  | Any record except a relation | Any of the four entities |
| `tupa.entity.v1.attendee`  | Event                        | Person                   |
| `tupa.entity.v1.venue`     | Event                        | Place                    |
| `tupa.entity.v1.organizer` | Event                        | Person or organization   |
| `tupa.entity.v1.member`    | Person                       | Organization             |
| `tupa.entity.v1.identity`  | Contact                      | Person                   |

```ts
import { entityLink } from '@tupa/schemas/entities';

const person = await client.create('tupa.person', {
  name: 'Sam Liu',
  entityV1: { aliases: ['Sam'] },
});
const team = await client.create('tupa.organization', { name: 'Cycling Club' });
await client.create('tupa.relation', entityLink('member', person, team, { origin: 'manual' }));
```

`origin` records the writer's attribution. Use `import` for imported assertions. For `ai`, supply a confidence between 0 and 1 and nonblank `evidence` describing the basis, such as a reference to a section in the linked record. Attribution is a claim by the writer. The server does not infer links, validate claims or merge identities automatically. Read both directions through `GET /v1/records/{id}/related`. Deleted neighbors and deleted links are hidden there. Historical payloads remain in zone history.

## Local app associations

A link never grants access. Even the owner cannot make an edge between zones. All fields of a relation, including its evidence, are visible to zone readers. Keep private source identifiers and content out of these fields.

An authorized app can keep its own local association between an entity and an `EvidenceRef`. For each display call `resolveEvidence(ref, (page) => scopedClient.listEvidence(page))` with a fresh app-grant lookup. Forward the pagination arguments for ongoing grants. Use the value for display only. Clear it on missing evidence or authorization error. A changed revision or digest requires a new match. This helper checks identity. Server-side app grant checks enforce access. An owner session can also [save private references on the host](#private-references-across-owned-zones). Neither approach copies evidence into the shared record.

## Review possible duplicates

An owner can review two live records of the same entity type in the current zone. This workflow requires an account session. Scoped tokens and guest credentials cannot review or confirm. A confirmation creates a symmetric `tupa.entity.v1.duplicate` relation. Both original records, their IDs, fields and other links stay unchanged. Confirming A and B and then B and C creates two independent assertions. It never infers A and C.

1. Request `GET /v1/entities/{id}/duplicates?limit=30`. The server scans live records of the same type in ascending ID order, skipping the record itself and already confirmed pairs. The limit counts scanned records, ranges from 1 to 100 and defaults to 30. Continue with `after={next}` while `next` is present, even on a page where `items` is empty.
2. Review both source records via `GET /v1/records/{id}`. Each candidate supplies `id`, `type`, `revision`, `otherId`, `otherRevision` and `basis`. The two revisions identify the latest operations on the records. Candidate responses omit the actual names and aliases. Show both records to the user. A recurring event or two people with the same name may be distinct.
3. After explicit approval, send `POST /v1/entities/{id}/duplicates` with the following fields copied from that candidate and `confirm` set to `true`.

```json
{
  "otherId": "01900000-0000-7000-8000-000000000002",
  "revision": "01900000-0000-7000-8000-000000000003",
  "otherRevision": "01900000-0000-7000-8000-000000000004",
  "confirm": true
}
```

The name comparison uses the event title or the other entity's name plus `entityV1.aliases`. It applies Unicode NFKC, trims and collapses whitespace, and lowercases each full string. Two matching primary names yield `name`. A match involving an alias yields `alias` when the primary names differ. There is no fuzzy or partial matching.

The server rechecks both revisions and the match before committing. A changed source returns HTTP 409. Refresh and review again. A missing, deleted or inaccessible endpoint in the selected zone returns 404. Self-links, different types or nonmatching records return 422. The server never uses another zone to complete a pair.

Confirmation returns HTTP 200 with the relation, ordering `from` and `to` by ID. Confirming from either end reuses the same relation. Its `origin` is `manual` and `evidence` is the match basis. `fromRevision` and `toRevision` pin the reviewed operations. Use `fromClock` and `toClock` to find corresponding timestamps in each record's history. Zone readers can see the relation, including these references. A later name change does not silently rescind a human decision.

Send `DELETE /v1/entities/{id}/duplicates/{otherId}` to withdraw the decision. Either order works. HTTP 200 returns the tombstoned relation. The decision remains in its history and the pair can appear for review again. A later confirmation reuses its ID. Ordinary record writes, sync pushes and history replays cannot edit a reviewed relation. An owner restoring a trusted archive can preserve an existing assertion after restoring its endpoints, including tombstones. Original operation IDs then describe the source installation. Archive restore does not recreate the source history or verify that a person made the decision.

The SDK exposes `client.duplicateCandidates(id, { limit, after })`, `client.confirmDuplicate(id, { otherId, revision, otherRevision, confirm: true })` and `client.removeDuplicate(id, otherId)` on the zone client.

## Private references across owned zones

A signed-in owner can attach one reviewed piece of evidence from another owned zone to an entity. For example, attach a private book title to a shared trip place. The pointer is account-private. It never enters the place, zone feed, related records, MCP or a portable zone archive. Other trip members and the app holding the evidence token cannot see the connection. A full installation backup includes the private table.

1. [Preview the source field](app-grants.md) and obtain explicit approval for the recipient grant. Use an existing matching grant when available. The pointer does not give the recipient any additional access.
2. Call `owner.addEntityReference({zoneId, entityId, grantId, ref})` with the target zone and the reviewed source reference. This uses `POST /v1/me/entity-references`. Retrying returns the same pointer ID. A grant ID alone conveys no authority.
3. Read `owner.entityReferences(zoneId, entityId, {limit, after})` via `GET /v1/me/entity-references?zoneId=...&entityId=...`. Each item contains the ID, grant ID, reference and current approved value. Follow `next` even for an empty page. The page size is 1–20. Retry reads on a concurrent change (409).
4. Call `owner.removeEntityReference(id)` via `DELETE /v1/me/entity-references/{id}` to forget only the connection.

The server stores no value in the pointer. Reads require the live grant and the original revision, even for an ongoing policy. Editing the source, deleting either endpoint or revoking the grant removes the pointer. Expired grants hide their pointers. Re-authorizing does not resurrect an old link. A client must discard cached results when access ends. A reference cannot retract an already exported copy.
