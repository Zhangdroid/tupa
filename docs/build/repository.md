# Work in this repository

The repository holds the backend (the server, the TypeScript SDK that apps use to talk to it, and the tools to run and test it) and the shared [design base](../../design/README.md). It has no app screens. Earlier app prototypes are on the [archive branch](https://github.com/Zhangdroid/tupa/tree/archive).

![Your apps connect over the HTTP API or SDK, AI agents over MCP and invited people through guest access. All of them pass through an arch, where Tupa checks every request. Under the arch are records, files, search and sync. On the other side are the parts you choose: a SQLite or D1 database, files on disk, R2 or S3, and optional local or hosted AI models. Tupa runs on your computer, a NAS or Cloudflare.](../architecture.svg)

## Repository layout

```text
server/         The service: HTTP API, sync, permissions, search, AI, storage
packages/
  schemas/      Record types and validation shared by the server and every client
  sdk/          TypeScript client, including the offline SQLite replica
  account/      The sign-in that every web app shares
  account-apple/  The same for iPhone and iPad, as a Swift package
scripts/        Commands to set up, run, back up and verify an installation
conformance/    Black-box tests that any implementation of the protocol must pass
examples/       Small samples: a custom record type and an AI SDK client
design/         Shared design tokens and basic controls, with a web preview
docs/           Guides, grouped by topic
```

The `compose*.yaml` files and the `Dockerfile` run the service in a container. [.env.example](../../.env.example) lists every setting.

### Inside the server

| Folder                                  | Responsibility                                                              |
| --------------------------------------- | --------------------------------------------------------------------------- |
| [api](../../server/api)                 | Assembles all routes and publishes `/openapi.json`. Start reading here.     |
| [core](../../server/core)               | Host-independent contracts and the extension interface                      |
| [records](../../server/records)         | Create, edit, sync and query records, plus links between them               |
| [assets](../../server/assets)           | File upload, download and storage usage                                     |
| [auth](../../server/auth)               | Accounts, passkeys, sessions, app grants, access log and reviewed proposals |
| [sharing](../../server/sharing)         | Spaces, invitations and guest access                                        |
| [projections](../../server/projections) | Personal views of shared facts, such as one person's part of a bill         |
| [finance](../../server/finance)         | Rules for purchases, splits and repayments                                  |
| [memory](../../server/memory)           | Search, text extraction, cited evidence and place lookup                    |
| [ai](../../server/ai)                   | Model providers and task routing                                            |
| [mcp](../../server/mcp)                 | The MCP endpoint for AI agents                                              |
| [jobs](../../server/jobs)               | Durable background queue and indexing                                       |
| [storage](../../server/storage)         | SQLite and disk, Cloudflare D1 and R2, S3, and the SQL migrations           |
| [web](../../server/web)                 | Serves the built web apps next to the API                                   |
| [runtime](../../server/runtime)         | Entry points for Node.js and Cloudflare Workers, and command-line tools     |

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

The vault tests need `restic`, and [backend CI](../../.github/workflows/backend.yml) runs the full set.

Every change gets the format, lint and type check. Backend tests skip changes that touch only `design`, `apps` or guides. [Frontend tests](../../.github/workflows/frontend.yml) run for `design`, `apps`, `packages` and shared root configuration.

Deploying to a remote host is a separate [operator action](../operate/setup.md#cloudflare).

- Add a record type, storage service, AI model or host: [extension guide](extensions.md)
- Build a client: [app starter](app-kit.md) and [Trip example](trip.md)
- Decisions and working rules for contributors and agents: [AGENTS.md](../../AGENTS.md)
