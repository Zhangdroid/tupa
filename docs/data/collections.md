# Collections across Books, Notes, Places and Photos

A reading list can include a book, a field note and a place to visit. An album of [Photos](../../apps/photos/APP.md) is a collection of photos and films. Keep all four records in the same zone. The collection and links share ordinary zone visibility, including tags, order and favorites. Put private preferences in a private zone. A collection never grants access to another zone.

## Create a collection and add a member

Use `POST /v1/records` with `type: "tupa.collection"` and a title. Existing title-only collections still work. The shared schema helpers generate the same portable payloads for online and offline writes.

```ts
import {
  collectionPayload,
  collectionMembership,
  collectionSnapshot,
} from '@tupa/schemas/collections';

const payload = collectionPayload('Wildflowers', {
  tags: ['Research', 'Spring'],
  favorite: true,
  position: 10,
});
const group = await client.create('tupa.collection', payload);
const addition = collectionMembership(group, book, { tags: ['Read next'], position: 20 });
```

Send the complete `addition` object to `POST /v1/records`. For a queued mutation use its `type`, `source` and `payload` as the mutation's type, source and patch. Send both endpoints before their links. The helper's stable source is `tupa.entity.v1.collectionMember:{collectionId}:{memberId}`. A second create with that source returns HTTP 409. Look up the existing link by type and source, including tombstones with `deleted=1`, before deciding whether to restore it.

The link is a `tupa.relation` with `kind: "tupa.entity.v1.collectionMember"`, `from` equal to the collection ID and `to` equal to a book, note, place, photo or video ID. Nested collections, reversed directions and other target types are invalid. The helper uses `origin: "manual"`. Imports can use `"import"`. Other custom relation kinds keep their existing behavior.

## Order, edit and restore

Both collections and membership links accept a top-level array of nonempty string `tags` and an optional `collectionV1` object with `favorite` (boolean) and `position` (nonnegative safe integer). Tags and preferences on a link are specific to that collection. The original item's fields stay unchanged. For example, patch the link through `PATCH /v1/records/{relationId}`.

```json
{ "patch": { "tags": ["Finished"], "collectionV1": { "favorite": true, "position": 2 } } }
```

The nested object is a single sync field. Preserve the other setting when updating one and include the last observed `expected` clock to detect concurrent changes. Remove a member with `DELETE /v1/records/{relationId}`. Restore it with `PATCH` and `{"deleted":false}`. Deleting the collection or target hides its links without cascading. Restore either endpoint to display any remaining live links.

## Derive the offline view

Call `collectionSnapshot(zoneId, currentRecords)` with the reconciled local state, including pending edits. Supply at most one current envelope per ID. The helper skips other zones, missing or deleted endpoints, deleted links and unrelated relation kinds. It reads no network or storage state and never mutates the input. Recompute after edits, sync or restore. Discard the view if authorization ends. The label of a photo or film without a title is empty. Other members without one are left out.

Favorites sort first, then assigned positions from low to high, then unpositioned entries. Record IDs break ties. Helpers trim and deduplicate tags without folding case. The generic records API allows clients to omit a stable source. If multiple live links exist for the same pair, the lowest relation ID supplies preferences and `additionalRelationIds` identifies the others. Review all links before removing the item completely.
