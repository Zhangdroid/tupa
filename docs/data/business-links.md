# Reusable business links

## Within one shared zone

Apps can use ordinary `tupa.relation` records and the same four reserved roles. Everyone with access to that zone may see both endpoints and the link. Only use this when sharing the relationship itself is intended.

| Kind after `tupa.entity.v1.` | From                             | To                                   |
| ---------------------------- | -------------------------------- | ------------------------------------ |
| cites                        | note, task, book, event, booking | book, bookmark, note, document, file |
| author                       | book, document                   | person, organization                 |
| itinerary                    | trip                             | booking, event, task, place          |
| followUp                     | task, reminder                   | note, event, booking, trip           |

```ts
import { businessLink, businessLinks } from '@tupa/schemas/business';

const relation = businessLink('tupa.entity.v1.cites', note, book);
// Enqueue relation.type, relation.source and relation.payload in the local write queue.
const direct = businessLinks(note.zoneId, note.id, reconciledSnapshot);
```

The helper accepts live, distinct endpoints from one zone. It gives each direction and role a deterministic source key for deduplication. The server checks endpoint types and zone membership and permits only `kind`, `from`, `to` and `origin` (manual or import) in these payloads. Existing app-defined relation kinds are unchanged. Tombstone the relation to unlink. Tombstoning an endpoint hides its links until restored. Build the view from a reconciled snapshot for one account on one host. Only direct links are included and each result identifies its relation. No inferred or transitive links are added.

## Across zones, for the owner only

A note in a shared reading list can privately reference a book title in a different zone. First preview the evidence available under the selected app grant. Show the user the source field and value, grant and intended target. After they approve this particular association, use an owner session to call `POST /v1/me/entity-references`.

```ts
const scope = { appId: grant.appId, targetType: 'tupa.note' as const };
const link = await client.addEntityReference({
  ...scope,
  zoneId: note.zoneId,
  entityId: note.id,
  expectedTargetOp: reviewedNote.source.revision,
  grantId: grant.id,
  ref: reviewedEvidence.ref,
  confirm: true,
});
const page = await client.entityReferences(note.zoneId, note.id, scope);
```

Take the target operation ID from the reviewed write or the matching timeline entry. Verify the record, zone and host/account when presenting the preview. The server checks the current target type and operation on creation. Subsequent edits to the same target preserve the link. Deleting it removes the link. To detach manually, use `DELETE /v1/me/entity-references/{id}` with `link.id`.

The additional target types are book, bookmark, note, document, file, task, reminder, trip, booking and collection, with the `tupa.` prefix. GET requires both `appId` and `targetType` to list these links. The original person, place, organization and event API continues without those fields. An app ID filters an existing owner grant. It grants no authority. App tokens cannot use this API.

Resolve references on use. Source edits, revocation and expiry make old evidence unavailable. Never write returned evidence, IDs, grants or references into shared records, exports or local shared indexes. The private pointer is outside zone sync. If the owner is offline or permission cannot be verified, hide the value. This mechanism does not let someone who can read a note follow its owner's private references.
