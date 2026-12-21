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

1. [Preview the source field](../access/app-grants.md) and obtain explicit approval for the recipient grant. Use an existing matching grant when available. The pointer does not give the recipient any additional access.
2. Call `owner.addEntityReference({zoneId, entityId, grantId, ref})` with the target zone and the reviewed source reference. This uses `POST /v1/me/entity-references`. Retrying returns the same pointer ID. A grant ID alone conveys no authority.
3. Read `owner.entityReferences(zoneId, entityId, {limit, after})` via `GET /v1/me/entity-references?zoneId=...&entityId=...`. Each item contains the ID, grant ID, reference and current approved value. Follow `next` even for an empty page. The page size is 1–20. Retry reads on a concurrent change (409).
4. Call `owner.removeEntityReference(id)` via `DELETE /v1/me/entity-references/{id}` to forget only the connection.

The server stores no value in the pointer. Reads require the live grant and the original revision, even for an ongoing policy. Editing the source, deleting either endpoint or revoking the grant removes the pointer. Expired grants hide their pointers. Re-authorizing does not resurrect an old link. A client must discard cached results when access ends. A reference cannot retract an already exported copy.

## Inspect a direct identity and its evidence

Use an account session in the selected zone. A person, place, organization or event can be the starting entity. Guests, scoped tokens and app grants cannot use these views. They never resolve private references from other zones. The ordinary record permissions for the underlying zone remain unchanged.

| GET endpoint                  | Contents                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/v1/entities/{id}/identity`  | Direct duplicate decisions and contact identity links, including inactive links with redacted details |
| `/v1/entities/{id}/relations` | Direct live relationships in either direction, ordered by relation ID                                 |
| `/v1/entities/{id}/timeline`  | The same live links, newest linked occurrence first, with ties ordered by relation ID                 |

Each page contains `entity`, `items` and an optional `next` cursor. Set `limit` from 1 to 50, default 20. Pass the returned cursor as `after` without changing the entity, zone, view or filters. A zone record change can invalidate a page or its cursor. On HTTP 409 discard the partial result and start over. The server checks authorization on every page. Discard results when access ends.

Read `assessment` and `status` together. A `confirmed` duplicate records a past review. Only `current` means both endpoint versions still match that review. A `stale` review needs another look. A `deleted` endpoint or `revoked` link retains identifiers in the identity view while omitting the neighbor label, occurrence time, evidence and confidence. Ordinary manual, import and AI links are `asserted`, `imported` and `inferred` respectively, with `unverified` status while active. Even a high confidence is a claim by the source. No match grants access or follows links through another identity.

For a live review, `review.entityRevision` and `review.otherRevision` identify the exact reviewed operations. Their corresponding clocks and optional `entitySeq` and `otherSeq` locate the original entries in each record's history. Sequence numbers are omitted when that history is unavailable, for example after importing a portable snapshot. Inspect the decision itself with `GET /v1/records/{relationId}/history`. Other links expose only the writer's supplied evidence and confidence when present. The views return selected labels and identifiers instead of full record payloads.

### Find meetings attended by a person

First review `client.entityIdentity(personId)` to distinguish the chosen person from namesakes. Then use the same zone client to query their direct event links.

```ts
const meetings = await client.entityTimeline(personId, {
  direction: 'in',
  kind: 'tupa.entity.v1.attendee',
  from: '2026-01-01T00:00:00Z',
  to: '2026-02-01T00:00:00Z',
});
const memberships = await client.entityRelations(personId, {
  direction: 'out',
  kind: 'tupa.entity.v1.member',
  origin: 'manual',
});
```

Relations and timelines accept exact `kind`, `direction` (`in` or `out`) and `origin` (`manual`, `import` or `ai`) filters. Timeline bounds are ISO instants, inclusive at `from` and exclusive at `to`. The linked record supplies the occurrence time, such as an event's start. Undated records fall back to their creation time. Two different links to the same record remain two results.

## Preview duplicate links in batches

A signed-in owner can call `POST /v1/entities/duplicates/preview` in the selected zone. To compare a selection, send `{"ids":[...entity IDs...]}` with 2–32 distinct live entity IDs. All must belong to this zone. Comparisons skip unlike types. The operation is read-only. It returns no names, aliases or other payload fields.

For a complete scan of one type, start with `{"type":"tupa.person"}`. Follow `next` as `after` with the same type, including after pages with no matches. The scan emits each pair sharing a normalized key once, up to 128 pairs per page. A primary-name match takes precedence even if several aliases also match. Large groups sharing the same name can still yield a quadratic number of results. Prefer a selection when available. A record change can invalidate the cursor with HTTP 409. Restart a stale scan before reviewing results.

Migration 0019 queues existing live entities. An edit, deletion or restore transaction invalidates previous keys immediately. A query prepares up to 64 pending records per request in the selected zone and type. An empty page with a cursor can indicate preparation. Resume it to complete the scan. Single-entity queries retain a bounded scan fallback during preparation. The derived key table stores zone- and type-specific digests. Names have low entropy, so treat these digests as sensitive and protect the database and backups. The response never contains normalized names, digests or aliases. A preview remains a hint. Explicit confirmation checks the original records again.

`scanned` counts same-type comparisons in a selection or matching candidate pairs on a full scan page. Each matching pair appears with a `basis` and one review status.

- `candidate` has no previous link. `revoked` has a withdrawn link. Review the two records and past decisions before approving either case. The `confirmation` object deliberately lacks the approval flag. Only after an explicit decision, add `confirm: true` and send it to the existing `POST /v1/entities/{id}/duplicates` using the item's first ID.
- `current` has a live decision covering both revisions. `stale` has a live decision covering older revisions. Inspect the identity view before withdrawing a previous decision. The preview lists present name or alias matches only. A renamed pair may no longer match and still have a decision in the identity view.

No record is merged, rewritten or deleted. Approval adds one direct, reversible assertion. Approving two pairs never creates a third. Finish a paginated scan before writing any decision.

Use `client.previewDuplicates(input)` from the SDK with an owner session. Discard outstanding previews after signing out or switching zones.

## Inspect a connected identity without merging records

An owner session can request `GET /v1/entities/{id}/cluster?depth=4&limit=50`. This is an explicit, read-only, single-zone expansion of **current manual duplicate confirmations**. The ordinary identity view still lists only direct evidence and records stale and withdrawn decisions. Guessed names, aliases, contact links, imported suggestions and private references cannot create paths.

```ts
import { identityPath } from '@tupa/schemas/entity-cluster';

const cluster = await client.entityCluster(person.id, { depth: 4, limit: 50 });
const path = identityPath(cluster, other.id);
```

- Each member is returned once. `direct` means that exact pair was confirmed. A `transitive` member is reachable through other decisions. It has no separate confirmation against the starting entity. Do not use it as proof of a person's identity, for permissions or as consent to copy attributes.
- Each `via` describes one reviewed edge, including its parent, relation ID, relation revision and the matching basis. `identityPath` walks a shortest path from the selected entity. It returns an empty path for the starting record and undefined for a record missing from this result. The parent's direct identity view provides the precise review history. Revoke an individual link using the existing duplicate removal API. Alternate paths may remain.
- `depth` ranges from 1 to 6 and `limit` from 1 to 100 other members. When `complete` is true, `representativeId` is the smallest record ID in that component. Use it only to group displays within this zone and snapshot. It can change after a new link, edit, withdrawal or deletion. Partial results have no representative. Increase bounds if appropriate. Large or densely connected groups can require scanning many links.
- The service compares both endpoint revisions and clocks at every hop. A concurrent zone edit produces HTTP 409. Retry the query. No source records, review decisions, IDs or existing relationships are rewritten.

## Explore a personal knowledge graph

An owner session can ask `GET /v1/entities/{id}/graph` in the selected zone
for the neighborhood of a live person, place, organization or event. The SDK
can explain, for example, why another person appeared through a shared note.

```ts
import { knowledgePath } from '@tupa/schemas/knowledge-graph';

const graph = await client.knowledgeGraph(personId, { depth: 2, limit: 40 });
const explanation = knowledgePath(graph, otherPersonId);
```

The server follows active relations in both directions through live records,
including non-entity records. Each item contains the parent ID, traversal depth
and one existing relation summary, with direction relative to the parent.
Relation IDs and revisions, both endpoint revisions (root or earlier step),
and any supplied evidence support inspection. A connection through a note
does not establish that two people met. Only current reviewed duplicate
edges carry confirmed status. Edited or withdrawn reviews cannot bridge
nodes. AI links require `includeInferred=yes` and retain their assessment
and confidence. No private app references, record bodies or other zones
are searched. Treat labels and evidence as sensitive.

Depth defaults to 2 (1–4). The edge limit defaults to 50 (1–100). Edges are
ordered by breadth, then relation ID, preserving parallel links and cycles
once per relation. `truncated` means the limit omitted links within the
requested depth. `knowledgePath` returns one shortest path in the response,
an empty array for the root or undefined when the target is absent. Absence
does not rule out a connection beyond those bounds. Discard the result on
session or zone change and query again before acting. Concurrent changes
can return 409 and require a fresh read. There are no writes or model calls.

## Automatically group people across owned zones

Call `POST /v1/me/people/graph` from a trusted account session after the
owner chooses the zones. This builds a private identity view at query time.
The same request sees new records and relationship changes on refresh.
An app token, a guest invitation or a model cannot request this view.

```ts
const view = await owner.personGraph({
  zoneId: personalId,
  personId: person.id,
  zoneIds: [personalId, tripId],
  depth: 2,
  limit: 20,
});
for (const member of view.members) {
  // Keep zoneId with each record ID. Inspect graph.items and graph.truncated.
  const { entity, items } = member.graph;
}
```

Choose 1–6 distinct owned zones including the starting zone. Depth is 1–3
and limit is 1–30 per member. Each member carries a live neighborhood using
the [single-zone graph](#explore-a-personal-knowledge-graph) with AI links
excluded. The first member is the selected person. Additional members are
automatic matches with evidence IDs and revisions. No email field or raw
contact payload is added to the proof. Existing labels and relation evidence
can contain personal data. Keep the entire response private.

For a match, each person needs a single live manual `tupa.entity.v1.identity`
relation from a contact. The stored email must match exactly and the person
names must match after Unicode, whitespace and case normalization. Ambiguous
matches within a zone, conflicting names and multiple manual contact links
block grouping. A name alone, an import or a guessed relationship cannot
bridge zones. Even a manual label or shared address can be wrong. Never use
this heuristic to authenticate someone, combine financial balances, resolve
a grant or transfer private annotations.

Use `POST /v1/me/people/isolation` to keep one person separate across devices.

```ts
await owner.isolatePerson({ zoneId: tripId, personId: other.id, isolated: true });
```

Refresh after a change or HTTP 409. Set `isolated: false` to allow matching
again. The exclusion survives edits and soft deletion. Neither operation
changes source IDs, zone relations, memberships or the sync feed. A full
installation backup preserves exclusions. Zone exports do not include them.
