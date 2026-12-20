# Tupa

**One backend for your apps and AI agents.**

Tupa gives your data a home you control. Apps can read and sync the same records, friends can access a space you share, and an agent can search just the records you allow. Run it on your computer, a NAS or Cloudflare.

[Get started](docs/setup.md) · [Set up with an agent](AGENTS.md#setting-up-tupa-for-a-user) · [Build an adapter](docs/extensions.md) · [Explore the code](server)

![Apps, agents and people connect to Tupa. Shared schemas and access rules work across deployment targets, storage adapters and optional AI models.](docs/architecture.svg)

## One trip, three ways to use it

A travel app saves a booking, a place and a receipt in a trip space. A friend opens the itinerary in a browser. An agent with a read-only MCP token for that space can look up the booking. Your other spaces stay private.

Those records have stable IDs, typed fields and links to each other. Another app can work with the same data through the API. To change hosts, [export the space](docs/cloud-archive.md) and restore the records and original files on the new installation.

## Get started

With Node.js 24.11+ and pnpm 12.30.1, start locally from a checkout. No AI key or database setup is required.

```sh
node scripts/start.mjs local --apply
```

For a [NAS or Cloudflare](docs/setup.md), choose the host and Tupa selects storage. Add optional AI through a private [.env](.env.example) or Worker secrets. Leave AI off to start.

### Let an agent set it up

Copy this into a coding agent with access to the repository.

> Set up Tupa for me. Read AGENTS.md, ask where I want it to run and whether I want local AI, hosted AI or neither. Tell me which permissions and secret names are needed. Show me the setup plan. Verify the service and leave the first account for me to create.

The [machine-readable planner](scripts/start.mjs) works before dependency installation. It can list [available targets](scripts/start/targets.mjs) with `node scripts/start.mjs --plan --json`.

## Extend Tupa

- **Data** · Define a namespaced record type with [a small schema](examples/reading.mjs). The server validates writes and exposes the schema to clients.
- **Storage** · Choose [metadata and file adapters](server/storage/contracts.ts) independently. The current metadata contract requires SQLite-compatible behavior.
- **Models** · Bind a model to a [task and protocol](docs/cloud-ai.md). Connect a local server, a gateway or your own adapter. Inference is off until configured.
- **Hosting** · Register a [deployment target](scripts/start/registry.mjs) to add it to the agent planner.

## Personal memory

Import a calendar or a message, upload an original, then use the same search API from an app or the read-only MCP tool `search_memory`. Results link to records, recognized text and sampled video frames. Appointment matches include time zone and source evidence. [Try memory search](docs/search.md).

Mix [runtime, storage and AI](docs/portability.md) independently. For example, run a Worker with D1 and an existing S3 bucket, or run Node locally with SQLite, offline OCR and a hosted chat model. Vendor-specific code lives in adapters.

## Find a feature

| What you want to understand                     | Source                                                                                                                                      | Guide                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| First account, login, sessions and recovery     | [Authentication](server/auth) · [Passkeys](server/auth/passkeys.ts)                                                                         | [Sign-in](docs/cloud-auth.md)                                    |
| Invite a friend, grant access or revoke it      | [Sharing](server/sharing) · [Guest listener](server/sharing/guest-listener.ts)                                                              | [Sharing and permissions](docs/cloud-sharing.md)                 |
| Store, edit, search and sync data               | [Records](server/records) · [Sync](server/records/sync.ts) · [Search](server/records/query.ts)                                              | [Data API](docs/protocol.md#api-and-isolation)                   |
| Upload files, serve downloads and count storage | [Assets](server/assets)                                                                                                                     | [Private files](docs/cloud-assets.md)                            |
| See exactly where information lives             | [SQLite and local files](server/storage/local.ts) · [D1 and R2](server/storage/cloudflare.ts) · [SQL migrations](server/storage/migrations) | [Storage lifecycle](docs/protocol.md#sync-and-storage-lifecycle) |
| Move data to another installation               | [Archive command](scripts/archive.mjs) · [Migration test](scripts/roundtrip.mjs)                                                            | [Export and restore](docs/cloud-archive.md)                      |
| Configure an AI provider                        | [AI](server/ai) · [Task contracts](server/ai/contracts.ts)                                                                                  | [Provider options](docs/cloud-ai.md)                             |
| Connect an MCP client                           | [MCP](server/mcp)                                                                                                                           | [Permissions and tools](docs/cloud-mcp.md)                       |
| Find the built-in account and guest pages       | [Portal](server/portal) · [Translations](server/portal/translations.ts)                                                                     | [Guest access](docs/cloud-nas.md)                                |

## Develop and deploy

- [HTTP entry point](server/api/app.ts) wires middleware and routes. A running instance publishes the [OpenAPI description](server/api/openapi.ts) at `/openapi.json`.
- [Node.js](server/runtime/node.ts) and [Workers](server/runtime/worker.ts) select the storage implementation. [Core contracts](server/core) keep business logic independent of the host.
- [Schemas](packages/schemas) define supported records and import formats. The [TypeScript SDK](packages/sdk) provides a client for the service. [Design tokens](packages/tokens) style the built-in portal.
- [Scripts](scripts) handle setup, builds, deployments and data transfer. [CI](.github/workflows/ci.yml) runs the checks and tests the container.

```sh
pnpm check
pnpm test
node --test scripts/start.test.mjs scripts/archive.test.mjs
pnpm build
pnpm cloud:roundtrip
```

The round-trip test uses temporary accounts on local instances. Remote deployment is a separate [operator action](docs/setup.md#cloudflare).

## Application archive

The [archive branch](https://github.com/Zhangdroid/tupa/tree/archive) preserves [Trip](https://github.com/Zhangdroid/tupa/tree/archive/Trip), [Fitness](https://github.com/Zhangdroid/tupa/tree/archive/Fitness), the [website and Trip connector](https://github.com/Zhangdroid/tupa/tree/archive/apps), and the [React Native workspace](https://github.com/Zhangdroid/tupa/tree/archive/legacy/react-native).
