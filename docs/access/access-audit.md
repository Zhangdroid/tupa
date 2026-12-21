# Private access history

A signed-in account can review use of its [evidence grants](app-grants.md), personal projections and MCP tools. Only a login session for that account can read the history. A zone owner or installation administrator receives no API access to a participant's private history. A host operator with direct access to the database can still read it.

## Review access

Use `GET /v1/me/access-audit` or `client.accessAudit()`. The optional `appId` and `grantId` filters match exactly and can be combined. An issued grant ID remains useful after revocation. Use `limit` from 1 through 100 (default 50) and pass `next` as `before` with the same filters. Stop when `next` is absent.

```ts
const page = await client.accessAudit({ appId: 'example.library', limit: 10 });
if (page.next !== undefined) {
  const older = await client.accessAudit({
    appId: 'example.library',
    limit: 10,
    before: page.next,
  });
}
```

Version 1 returns `items` in descending sequence order. Sequences are local to the account. Another account's activity cannot cause gaps in them. A page excludes the `before` sequence. Refresh from the beginning to see new events. The separate `GET /v1/me/audit` history covers account changes such as issuing and revoking credentials.

| Field       | Meaning                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `seq`, `at` | Account-local sequence number and Unix time in milliseconds                                                                                                              |
| `source`    | `http` or `mcp`, assigned by the server                                                                                                                                  |
| `recipient` | `evidence`, `projection`, `app`, `read` or `write` for a personal access token, or `session`                                                                             |
| `appId`     | Owner-assigned app ID for an evidence, projection or app credential. Otherwise null. This identifies the intended recipient and does not prove the identity of a client. |
| `grantId`   | Evidence grant ID, projection grant ID or personal access token ID. Null for a login session.                                                                            |
| `purpose`   | Evidence policy kind or `fixed` for a selection, projection purpose, `shared`, `search_memory` or `list_memories` for an app, or registered MCP tool name                |
| `result`    | `ok` for a successful operation, `denied` for a rejected request including validation errors and stale snapshots, `error` for a server failure                           |

## Scope and privacy

- Each authenticated evidence or projection page produces one event, including an empty page. A projection event belongs to the account that accepted the binding and issued the credential. It stays private even when another account owns the zone.
- The MCP `list_evidence` tool produces one evidence event with source `mcp`. Other registered tool handlers record their server-defined tool name. Tool discovery and failures rejected by the protocol before a tool handler runs do not access data and produce no tool event. An authenticated evidence token denied by the app permission check, including an attempt to use MCP without approval, records a denial.
- An [app credential](../build/app-data.md) produces an event when it reads another type's shared fields, searches memory, lists extracted facts, calls an MCP tool or tries a route it may not use. Its ordinary HTTP reads and writes of the types it was given are not recorded here. The MCP tool `describe_access` returns no records and produces no event.
- Unattributable attempts with an invalid, expired or previously revoked token are excluded. Account previews, ordinary record requests and direct model calls are outside this history. An event records access by a credential. It cannot establish which person or AI model used the data.
- The table contains the account ID and the metadata above. It omits credentials and their hashes, device labels, IP addresses, zone and record IDs, participant identities, arguments, queries, paths, response content, result counts and error messages. Treat the remaining metadata as sensitive. App IDs and purposes can reveal interests.
- The server withholds data if it cannot record the access. After a successful audit write it checks authority again before returning data. A late revocation blocks delivery and the server corrects the event result. An MCP write may already have committed when an audit or final check fails. Check current state before retrying a write.

## Deployment and lifecycle

Apply [migration 0012](../../server/storage/migrations/0012_access_audit.sql) before updating a Worker. Node applies migrations at startup. History begins when the feature is installed. It stays in the local metadata database across grant revocation and is removed when the account is deleted. Zone exports omit it. Database backups can contain it. This version has no automatic time-based purge. Include the table in the host's storage planning and backup retention policy.
