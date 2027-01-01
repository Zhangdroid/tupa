# Tupa v1 portable protocol

This document describes the wire behavior for ordinary records, offline synchronization and the credential boundaries a replacement must preserve. It requires no particular language, database, application framework or SDK. The accompanying [test runner](README.md) exercises further capabilities including history, business rules, search, grants and MCP. Passing only the examples below is insufficient for replacing a host.

## Transport and scope

Use a trusted HTTPS origin. Use HTTP only on loopback for local testing. Record and account routes are under `/v1`. Discovery uses `GET /health` and `GET /openapi.json`. MCP uses `POST /mcp`. Use UTF-8 JSON with `Content-Type: application/json`. Object bytes are binary. Encode query components and path segments individually. Never forward authorization across redirects or put a credential in a URL, log, record or data export.

Use one bearer in `Authorization: Bearer <credential>`. Do not infer privileges from labels, email, an app ID or a previous successful request. Bind each replica, local queue and cursor to origin, account or guest identity, zone and any applicable invitation. An `X-Zone-Id` selects a zone within existing authority. It cannot expand authority.

| Credential      | Client behavior                                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account session | Discover identity and default Personal zone with `GET /v1/me`. Use a separate explicit zone for each replica. Account management uses a session.                                                              |
| Zone member     | An account session in a zone of someone else on the same host. Discover these zones with `GET /v1/me/records?type=...&shared=1`. After removal the zone answers 404.                                          |
| Personal token  | Honor read or write mode and any zone restriction. A zone-bound token defaults to that zone. Keep personal tokens separate from app grants.                                                                   |
| Guest           | Send an explicit shared zone on record and sync routes. Enforce view versus edit separately for each zone. A guest cannot use MCP.                                                                            |
| Evidence        | Read `GET /v1/memory/evidence`. Only explicitly enabled grants can use MCP and then only the `list_evidence` tool. Fixed selections are revision-bound. Ongoing grants cover specific facts and record types. |
| Projection      | Use `GET /v1/projections` or `POST /v1/projections/delta` without a zone header. The grant selects its own binding and purpose.                                                                               |
| Proposal        | Submit `POST /v1/ai/proposals` without a zone header. The grant selects a record and editable fields. Only the owner can approve a change.                                                                    |

A refresh uses `POST /v1/auth/refresh` with the current `refreshToken`. Serialize refreshes and replace both tokens together. Rotation invalidates the previous pair. Apps that share one login on a device use `POST /v1/auth/device` instead. It replaces the refresh token with a device key that does not rotate, and `POST /v1/auth/device/session` exchanges that key for a separate access token per app. A different account or guest invitation must never inherit that queue. A missing, invalid or unsupported bearer can produce HTTP 401. Insufficient permissions can produce 403. An out-of-scope resource may appear absent with 404. Do not infer record existence from a denial. Recheck access on reconnect, each page and before releasing a delayed response. Stop displaying a replica on confirmed loss of read access. Preserve unsent work privately for explicit recovery. Failed edits alone do not establish loss of read access.

Review [credential combinations](test_permission_matrix.py), [session rotation and sharing](test_access.py), [application revocation](test_authorizations.py), [MCP evidence](test_policies.py), [selected views](test_views.py) and [proposal decisions](test_proposals.py). The matrix specifies concrete response statuses and verifies that one credential never inherits another's capabilities.

## Values and records

Use lowercase UUIDv7 strings for new record, zone and operation identifiers. Treat server-assigned identities, bearer credentials and opaque pagination tokens as strings. Use integer cursors exactly within 0 through 9007199254740991. Use finite JSON numbers within the interoperable range of the clients. Preserve Unicode, explicit nulls, booleans, array order and unrecognized extension fields. JSON objects are compared by key and value. Never send duplicate keys.

[The sample record](snapshot.json) is a complete v1 envelope. Keep application fields inside `payload`. Ordinary writes supply changes only. The server owns the envelope.

| Field                    | Wire meaning                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`, `zoneId`           | Stable identity within the selected zone. The same record ID can occur in another zone.                                                                            |
| `type`, `schemaVersion`  | Immutable dotted type name and integer 1. Reserve `tupa.*` for built-ins. Use an application namespace for extensions. Never silently rewrite an unknown version.  |
| `source`                 | Optional stable import identifier, unique within a zone and type. Keep it unchanged.                                                                               |
| `createdAt`              | Creation instant. Normal creates return UTC with milliseconds, such as `2026-01-01T00:00:00.000Z`.                                                                 |
| `updatedAt`, `updatedBy` | Greatest accepted hybrid clock and the authenticated writer associated with that clock. A lower clock can change a different field without advancing either value. |
| `clocks`                 | Map of field names to winning hybrid clocks, including previously removed fields. A payload key `title` uses `p:title`. The deletion flag uses `deleted`.          |
| `deleted`                | Boolean tombstone independent of payload changes.                                                                                                                  |
| `payload`                | JSON object. An array or nested object is one atomic field.                                                                                                        |

Discover registered types with `GET /v1/schemas` and individual payload schemas with `GET /v1/schemas/{type}`. For example, `tupa.note` requires a title and string content. Validate the merged payload, referenced files and same-zone relationship endpoints before publishing a change. Financial and selected participant facts have additional revision and domain constraints. See [record validation](test_data.py), [finance](test_finance.py) and [selected facts](test_views.py).

## Apply an operation

Persist each operation before transmission. Each `POST /v1/sync` body contains `operations`, an ordered array of 1 to 10 operations. Keep the JSON request within 1 MiB and the resulting serialized record within 128 KiB, including metadata. Leave room for encoding overhead. Each operation contains the following fields.

- `id` and `op` are required. Allocate a new operation ID per edit. Keep the same operation ID, record ID and exact intent across transport retries. A record ID is never an authorization grant.
- Include `type` for creation. On update omit it or send the unchanged type. Optional `schemaVersion` is 1. Supply `source` on creation if required. Omit `zoneId`, `createdAt`, `updatedAt`, `updatedBy` and `clocks` from operations.
- `patch` is a JSON object of up to 256 changed top-level fields. `unset` is an array of up to 128 field names. Both default to empty. Never put the same name in both. Assigning null retains a key. Unsetting removes its value and retains the winning clock.
- Set `deleted` to true to tombstone or false to restore. Omitting it leaves deletion state unchanged. It defaults to false on creation.
- Supply a unique `clock` for offline ordering. If omitted the server orders the edit after the previous record clock using its own time. Optional revision guards are described below.

### Order field changes

A hybrid clock is 13 decimal Unix milliseconds, a hyphen, six decimal logical digits, a hyphen and a canonical lowercase device UUID. Compare complete clocks in unsigned ASCII lexicographic order. The device suffix breaks ties. Advance beyond all clocks observed by the replica. If physical time has not advanced, increment the logical component. Carry overflow into the next millisecond. A clock more than 120 seconds ahead of the server yields 422 `future_clock`. Never change the clock on a retry.

For each changed key independently, apply the operation only if the field has no previous clock or the incoming clock is strictly greater. On equality keep the previous value. Apply the same rule to unsets and the deletion flag. Set the envelope maximum clock and writer only if the incoming clock is greater or the record is new. Commit the valid record and its change event atomically. Different fields may have different winners.

When losing an edit would be unacceptable, send `expected` equal to the last observed `updatedAt`. For an ordinary update the clock must match the current maximum and the incoming clock must advance beyond it. A stale guarded edit returns 409 `revision_conflict`. If the current operation ID is known, include it as `expectedOp` together with `expected` to detect even lower-clock field edits. Sending `expectedOp` alone is invalid. Neither a sync cursor nor a device ID is an operation ID. See [guarded writes](test_expected.py).

### Replay this example

Send this exact body to `POST /v1/sync` in a fresh empty test zone using the appropriate session header and `X-Zone-Id`. It uses synthetic historical clocks for repeatability.

```json
{
  "operations": [
    {
      "op": "01905000-0000-7000-8000-000000000011",
      "id": "01905000-0000-7000-8000-000000000001",
      "type": "example.journal",
      "schemaVersion": 1,
      "source": "journal/42",
      "clock": "1718712000000-000001-01905000-0000-7000-8000-000000000003",
      "patch": { "title": "東京 · mañana", "data": { "old": 1 } }
    },
    {
      "op": "01905000-0000-7000-8000-000000000012",
      "id": "01905000-0000-7000-8000-000000000001",
      "clock": "1718712000000-000002-01905000-0000-7000-8000-000000000003",
      "patch": { "data": { "values": [1, false, null, "🌉"] } }
    }
  ]
}
```

Expect HTTP 200 with `{"items":[first,second]}` where each element is the complete envelope after that operation. The first payload contains `data.old`. The second exactly matches [snapshot.json](snapshot.json) after substituting the actual zone, authenticated writer and server creation time. The second operation replaces `data` as a whole. Both receipts retain the same creation time. Sending the body again returns the same receipts and no additional feed entries. [The executable example](test_wire_profile.py) verifies both receipts, page boundaries, replay in another zone, device ordering, equal clocks, unsets and nulls.

### Failure and recovery

Validate the batch envelope and operation shapes before applying anything. Business validation can fail after an earlier operation commits. Stop at the first rejection. When the position is known, a 4xx response includes a zero-based index, for example `{"error":"invalid_request","failedIndex":1}`. The index identifies an operation to review. It never acknowledges the preceding writes.

A committed operation replay returns its original receipt, which can predate the current record. Reusing its ID for a different record in the same zone returns 409. Never use a changed request with a previous operation ID. Ordinary unguarded replays may return the old receipt without comparing every submitted value. After timeout, disconnect, partial rejection or an uncertain response, retain the original pending operations and reconcile with the feed. Apply bounded backoff to transient failures. Investigate conflicts and validation failures before drafting a replacement. See [lost replies and partial commits](test_sync_faults.py) and [batch examples](test_data.py).

## Pull and reconcile

1. Request `GET /v1/sync?cursor=0&limit=30`. Page size is 1 to 100 and defaults to 30. The response includes `zoneId`, `items`, `cursor` and `hasMore`. Each item has integer `seq` and a complete `record`. Require the requested zone on the page and on every record.
2. Each `seq` must be strictly greater than the previous one and the requested cursor. Gaps are valid. A nonempty page ends at the last sequence number. An empty page echoes the input cursor and has `hasMore: false`. Reject malformed or out-of-scope pages before advancing the cursor.
3. In one durable local transaction, save all confirmed snapshots, overlay every pending edit and save the new cursor. Repeat while `hasMore`. A crash before commit must leave the old cursor available for replay.
4. Reconcile writes using the ordered receipts and a subsequent pull. Keep unconfirmed edits and attachment bytes until confirmed snapshots cover the affected field clocks. A later winner can differ from a receipt. Preserve unrelated pending work when resolving a conflict.
5. Optionally request `GET /v1/sync/watch?cursor=0&waitMs=0`. The response is a single `changed` boolean. A watch can wait up to 25000 ms. A wake is only a reason to pull again. It cannot advance the cursor. See [watch behavior](test_sync_watch.py).

Account sessions can opt in with `GET /v1/sync?checkpoint=1`. On a nonempty marked page save the lowercase 32-hex `checkpoint` with the cursor. Unmarked pages can return null. A previous implementation may omit the field. With a saved mark, send `checkpoint=<saved-cursor>.<mark>` on pulls and the same string in the POST body beside `operations`. A supporting server checks that exact event in the authorized zone before the page or batch. A mismatch returns 409 `history_changed` without applying the batch. Replays at or below that cursor echo the validated mark. The shared directory can also include a map of zone IDs to their latest marks in `checkpoints`. Never accept an omitted or changed proof at a previously marked position. Keep pending edits and ask the operator to compare copies. Older events have no retroactive identity. Pause writes during cutover since a precondition cannot fence a live installation switch mid-request.

## Related HTTP operations

| Operation   | Request and success                                                                                                                                                                                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create only | `POST /v1/records` with `type`, `payload` and optional `id`, `op`, `source`. Supply both IDs for retryable creation. Returns 201 and the record.                                                                                                                                                                  |
| Read        | `GET /v1/records/{id}` returns 200 and the record including tombstones.                                                                                                                                                                                                                                           |
| Change      | `PATCH /v1/records/{id}` accepts the operation fields except the path supplies the record ID. Returns 200 and the record. Use a stable `op` for retryable edits.                                                                                                                                                  |
| Delete      | `DELETE /v1/records/{id}` returns 200 and the tombstone. Use PATCH with `deleted: true` and a stable operation ID if retries need the original receipt.                                                                                                                                                           |
| List        | `GET /v1/records?limit=30&offset=0` returns live `items` and `next`, an offset or null. Use `deleted=1` for tombstones only. Offsets are unsuitable for synchronization.                                                                                                                                          |
| Attach      | Before writing a record with `assetId`, PUT the exact bytes to `/v1/assets/{lowercase SHA-256 hex}` in the same zone. The first upload returns 201. A repeat can return 200. A mismatched hash returns 422. GET the same path to verify bytes. Check [large asset capabilities](test_large_assets.py) separately. |

Keep a copy of this directory with the verified release. Run that same copy against fresh reference and candidate installations as described in [README.md](README.md). Compare successful case IDs and fingerprints before switching. Schema extensions, resource limits and deployment-specific behavior require additional tests.
