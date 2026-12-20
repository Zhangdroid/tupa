# Server

Start in the folder named after the feature. A feature's HTTP endpoints live in its `routes.ts` file. Tests sit beside the implementation.

| Folder             | Responsibility                                                                |
| ------------------ | ----------------------------------------------------------------------------- |
| [api](api)         | HTTP routing, authentication middleware, errors and OpenAPI                   |
| [auth](auth)       | Owner setup, passwords, passkeys, sessions, devices and personal tokens       |
| [sharing](sharing) | Zones, contacts, invitations, grants and the guest-only listener              |
| [records](records) | Record history, field conflicts, synchronization, search, timeline and import |
| [assets](assets)   | Uploads, resumable transfers, temporary downloads and storage usage           |
| [storage](storage) | Independent database and file adapters, plus ordered SQL migrations           |
| [ai](ai)           | Model registry, task contracts, streaming protocols and retrieval             |
| [memory](memory)   | Jobs, event extraction, multimodal fragments, vector lookup and search        |
| [mcp](mcp)         | MCP tools with access scoped to the authenticated caller                      |
| [portal](portal)   | Browser pages for owners and guests                                           |
| [runtime](runtime) | Node.js and Cloudflare Workers startup                                        |
| [core](core)       | Extension registration, identifiers, principal types and shared utilities     |

For example, a sync request passes through [access checks](api/app.ts), then [sync routes](records/sync.ts). The [record service](records/records.ts) resolves field conflicts. The configured [storage adapter](storage) persists the result, and [database triggers](storage/migrations/0001_cloud.sql) append the change in the same transaction.

See [extension contracts](../docs/extensions.md) for custom drivers, [model profiles](../docs/cloud-ai.md) for inference and the [schema package](../packages/schemas/src) for the wire format.
