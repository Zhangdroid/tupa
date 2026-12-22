# Tupa

**The self-hosted backend for a family of personal apps that share one private memory.**

Your plans, bookings, photos, notes and expenses usually live in separate apps. Tupa keeps them in one personal cloud that you run yourself. Apps read and write the same records, work offline and sync when they reconnect. You decide which people, apps and AI models can see what.

This repository contains the backend (the server, the TypeScript SDK that apps use to talk to it, and the tools to run and test it) the [design base](design/README.md) that every app shares, and the apps. [Trip](apps/trip) is the first one, on the web. Earlier app prototypes are on the [archive branch](https://github.com/Zhangdroid/tupa/tree/archive).

![Apps and AI agents connect over HTTP and MCP. Every request passes through access control before it reaches records, files, search and the configured storage and AI services.](docs/architecture.svg)

## What it does

| Capability          | In short                                                                            | Guide                                   |
| ------------------- | ----------------------------------------------------------------------------------- | --------------------------------------- |
| Records and history | Typed records for trips, notes, photos, expenses and more, with older versions kept | [Data](docs/data/protocol.md)           |
| Offline sync        | Edits are saved on the device and merged when it reconnects                         | [Sync](docs/sync/offline.md)            |
| Files               | Private originals, large uploads and thumbnails                                     | [Files](docs/data/cloud-assets.md)      |
| Accounts            | Passwords, passkeys, sessions and recovery codes                                    | [Sign-in](docs/access/cloud-auth.md)    |
| Sharing             | Invite someone to one space, with read or edit access that can be revoked           | [Sharing](docs/access/cloud-sharing.md) |
| App permissions     | Each app gets only the data the owner grants                                        | [App grants](docs/access/app-grants.md) |
| Search and memory   | Full-text search, text recognition in images, and answers that cite the source      | [Search](docs/memory/search.md)         |
| AI, off by default  | Local or hosted models, an MCP server, and AI edits that wait for approval          | [AI](docs/memory/cloud-ai.md)           |
| Backup and moving   | Verified backups, upgrade rehearsals and export to another host                     | [Recovery](docs/operate/recovery.md)    |

[All guides](docs/README.md)

## Repository layout

```text
server/         The service: HTTP API, sync, permissions, search, AI, storage
packages/
  schemas/      Record types and validation shared by the server and every client
  sdk/          TypeScript client, including the offline SQLite replica
  account/        The sign-in that every web app shares
  account-apple/  The same for iPhone and iPad, as a Swift package
scripts/        Commands to set up, run, back up and verify an installation
conformance/    Black-box tests that any implementation of the protocol must pass
examples/       Small samples: a custom record type and an AI SDK client
design/         Shared design tokens and basic controls, with a web preview
docs/           Guides, grouped by topic
```

The `compose*.yaml` files and the `Dockerfile` run the service in a container. [.env.example](.env.example) lists every setting.

### Inside the server

| Folder                            | Responsibility                                                              |
| --------------------------------- | --------------------------------------------------------------------------- |
| [api](server/api)                 | Assembles all routes and publishes `/openapi.json`. Start reading here.     |
| [core](server/core)               | Host-independent contracts and the extension interface                      |
| [records](server/records)         | Create, edit, sync and query records, plus links between them               |
| [assets](server/assets)           | File upload, download and storage usage                                     |
| [auth](server/auth)               | Accounts, passkeys, sessions, app grants, access log and reviewed proposals |
| [sharing](server/sharing)         | Spaces, invitations and guest access                                        |
| [projections](server/projections) | Personal views of shared facts, such as one person's part of a bill         |
| [finance](server/finance)         | Rules for purchases, splits and repayments                                  |
| [memory](server/memory)           | Search, text extraction, cited evidence and place lookup                    |
| [ai](server/ai)                   | Model providers and task routing                                            |
| [mcp](server/mcp)                 | The MCP endpoint for AI agents                                              |
| [jobs](server/jobs)               | Durable background queue and indexing                                       |
| [storage](server/storage)         | SQLite and disk, Cloudflare D1 and R2, S3, and the SQL migrations           |
| [web](server/web)                 | Serves the built web apps next to the API                                   |
| [runtime](server/runtime)         | Entry points for Node.js and Cloudflare Workers, and command-line tools     |

## Run it

You need Node.js 24.11+ and pnpm 12.30.1. No AI key or database setup is required.

```sh
node scripts/start.mjs local --apply
```

The service listens on [localhost:8787](http://localhost:8787) and stores its data in `.tupa-cloud`. It serves an API, and any web apps built into `dist/web`. To create the first account, run `node scripts/setup.mjs --link` in another terminal and open the link it prints. Without `--link` it asks for an email and password in the terminal. See the [setup guide](docs/operate/setup.md) for a NAS, Docker or Cloudflare.

You can also ask a coding agent:

> Set up Tupa for me. Read AGENTS.md, ask where I want it to run and whether I want local AI, hosted AI or neither. Tell me which permissions and secret names are needed. Show me the setup plan. Verify the service and leave the first account for me to create.

## Develop and deploy

```sh
pnpm install
pnpm check                   # format, lint and types
pnpm test                    # unit and integration tests
pnpm test:contract           # protocol tests on Node.js and Workers
pnpm build                   # bundle the server into dist/
```

Before a release, also run:

```sh
node --test scripts/start/*.test.mjs scripts/ops/*.test.mjs scripts/verify/*.test.mjs
python3 -I -B scripts/verify/recovery-smoke.py
pnpm cloud:roundtrip
```

The vault tests need `restic`, and [backend CI](.github/workflows/backend.yml) runs the full set.

Every change gets the format, lint and type check. Backend tests skip changes that touch only `design`, `apps` or guides. [Frontend tests](.github/workflows/frontend.yml) run for `design`, `apps`, `packages` and shared root configuration.

Deploying to a remote host is a separate [operator action](docs/operate/setup.md#cloudflare).

- Add a record type, storage service, AI model or host: [extension guide](docs/build/extensions.md)
- Build a client: [app starter](docs/build/app-kit.md) and [Trip example](docs/build/trip.md)
- Decisions and working rules for contributors and agents: [AGENTS.md](AGENTS.md)
