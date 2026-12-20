# Tupa Cloud

A self-hosted backend for personal data. Run it on your own computer or NAS with SQLite and local files, or on Cloudflare Workers with D1 and R2. The same HTTP API, sync protocol and archive format work on both.

**[Set up the server](docs/personal-cloud.md)** · **[Connect a NAS](docs/cloud-nas.md)** · **[Browse the server](server)** · **[Find the archived apps](https://github.com/Zhangdroid/tupa/tree/archive)**

## Find a feature

| What you want to understand                     | Source                                                                                                                                      | Guide                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| First account, login, sessions and recovery     | [Authentication](server/auth) · [Passkeys](server/auth/passkeys.ts)                                                                         | [Sign-in](docs/cloud-auth.md)                                          |
| Invite a friend, grant access or revoke it      | [Sharing](server/sharing) · [Guest listener](server/sharing/guest-listener.ts)                                                              | [Sharing and permissions](docs/cloud-sharing.md)                       |
| Store, edit, search and sync data               | [Records](server/records) · [Sync](server/records/sync.ts) · [Search](server/records/query.ts)                                              | [Data API](docs/personal-cloud.md#api-and-isolation)                   |
| Upload files, serve downloads and count storage | [Assets](server/assets)                                                                                                                     | [Private files](docs/cloud-assets.md)                                  |
| See exactly where information lives             | [SQLite and local files](server/storage/local.ts) · [D1 and R2](server/storage/cloudflare.ts) · [SQL migrations](server/storage/migrations) | [Storage lifecycle](docs/personal-cloud.md#sync-and-storage-lifecycle) |
| Move data to another installation               | [Archive command](scripts/archive.mjs) · [Migration test](scripts/roundtrip.mjs)                                                            | [Export and restore](docs/cloud-archive.md)                            |
| Configure an AI provider                        | [AI](server/ai)                                                                                                                             | [Provider options](docs/cloud-ai.md)                                   |
| Connect an MCP client                           | [MCP](server/mcp)                                                                                                                           | [Permissions and tools](docs/cloud-mcp.md)                             |
| Find the built-in account and guest pages       | [Portal](server/portal) · [Translations](server/portal/translations.ts)                                                                     | [Guest access](docs/cloud-nas.md)                                      |

## Run locally

Use Node.js 24.11 or later and the pnpm version in [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm cloud:dev
```

In a second terminal, run `pnpm cloud:setup` to open a ten-minute setup link on macOS or copy it on a supported desktop. Keep it private. After the first registration, sign in at [localhost:8787](http://localhost:8787). The default listener is local and registration is closed.

For a NAS, start with [Docker Compose](compose.yaml). The [private guest listener](compose.guest.yaml) and [Cloudflare Tunnel](compose.tunnel.yaml) are optional. Read the [NAS guide](docs/cloud-nas.md) before exposing a hostname.

## Develop and deploy

- [HTTP entry point](server/api/app.ts) wires middleware and routes. A running instance publishes the [OpenAPI description](server/api/openapi.ts) at `/openapi.json`.
- [Node.js](server/runtime/node.ts) and [Workers](server/runtime/worker.ts) select the storage implementation. [Core contracts](server/core) keep business logic independent of the host.
- [Schemas](packages/schemas) define supported records and import formats. The [TypeScript SDK](packages/sdk) provides a client for the service. [Design tokens](packages/tokens) style the built-in portal.
- [Scripts](scripts) handle setup, builds, deployments and data transfer. [CI](.github/workflows/ci.yml) runs the checks and tests the container.

```sh
pnpm check
pnpm test
node --test scripts/archive.test.mjs
pnpm build
pnpm cloud:roundtrip
```

The round-trip test uses temporary accounts on local instances. Remote deployment is a separate [operator action](docs/personal-cloud.md#deploy-to-your-own-cloudflare-account).

## Application archive

The [archive branch](https://github.com/Zhangdroid/tupa/tree/archive) preserves [Trip](https://github.com/Zhangdroid/tupa/tree/archive/Trip), [Fitness](https://github.com/Zhangdroid/tupa/tree/archive/Fitness), the [website and Trip connector](https://github.com/Zhangdroid/tupa/tree/archive/apps), and the [React Native workspace](https://github.com/Zhangdroid/tupa/tree/archive/legacy/react-native).
