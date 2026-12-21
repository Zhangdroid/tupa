# Tupa

**A family of personal apps with a shared memory you own.**

Your plans live in a calendar. Your bookings live in email. Your photos live somewhere else. Tupa brings them together in a set of local-first apps that feel familiar from the first tap. You choose where your data lives, who can see it and which AI can help.

[Run Tupa](docs/setup.md) · [Explore memory](docs/search.md) · [Choose your setup](docs/portability.md) · [Build an app](packages/sdk)

![Product concept showing one hotel booking across Mail, Calendar, Trips and Photos, connected by a private memory that can answer a question from the original email.](docs/vision.svg)

## Imagine planning a weekend away

A confirmation arrives in **Mail**. You add it to **Trips**. **Calendar** shows when to check in, and the photos you take that weekend appear alongside the places you visited. When a friend asks, “What time can we get into the hotel?”, your assistant can answer and show you the original email.

You share the itinerary with your friend. Your inbox stays private.

We want that same continuity across fitness, notes, expenses and the next app someone builds. The apps will share a design system, so you learn how to search, edit and share once. Each can still use the interactions that feel right on a phone, in a browser or on a desktop.

## Where we are

We’re starting with self-hosting. Our goal is to make every app feature free to self-host, without paid unlocks or limits on how many books or trips you can record. Your chosen infrastructure and AI providers may charge for usage.

In the planned apps, you can edit a trip offline and sync when you reconnect. Your personal cloud holds the authoritative shared state.

**The illustration is a product concept.** We're building the shared foundation first. This repository currently ships the self-hosted service, a TypeScript SDK, an MCP server and small account and sharing pages. The full app suite and its shared UI are in development. The earlier Trip and Fitness prototypes are preserved in the [archive](#application-archive).

| Try today                                                                    | What it does                                                                                               |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [Build a Trip client](docs/trip.md)                                          | Plan activities and reservations, share a trip and split purchases through the SDK.                        |
| [Connect two apps](server/memory/memory.test.ts)                             | Import a booking and link it to a trip from another client without copying the email.                      |
| [Search your memory](docs/search.md)                                         | Find an appointment, recognized text in a photo or a sampled video frame. Follow the result to its source. |
| [Invite a friend](docs/cloud-sharing.md)                                     | Share one space, choose read or edit access and revoke it later.                                           |
| [Bring your own AI](docs/cloud-ai.md)                                        | Grant a compatible agent scoped tools or choose different models for different tasks.                      |
| [Reuse shared facts privately](docs/personal-views.md)                       | Record a purchase once. Let each participant authorize only their personal financial activity.             |
| [Edit records offline](docs/offline.md)                                      | Keep edits in SQLite across restarts and reconcile with the cloud on reconnect.                            |
| [Link people and events](docs/entities.md)                                   | Connect people, organizations, places and events inside a space.                                           |
| [Limit app access](docs/app-grants.md)                                       | Share selected evidence or one approved field, then revoke access independently.                           |
| [Import a local collection](docs/connectors.md)                              | Import calendars, mail, contacts, Markdown, CSV and JSON with persistent checkpoints.                      |
| [Follow changes](docs/sync-watch.md)                                         | Wake an online client and resume from its last committed cursor.                                           |
| [Review AI suggestions](docs/proposals.md)                                   | Scope suggestions to specific fields and approve, reject or undo an edit.                                  |
| [Review access](docs/access-audit.md)                                        | Inspect account-private activity for app grants, projections and MCP.                                      |
| [Search a region](docs/regions.md)                                           | Find records by coordinates using private place boundaries or a trusted catalogue.                         |
| [Transfer large files](docs/cloud-assets.md)                                 | Check the host's capabilities and resume a verified transfer with the SDK.                                 |
| [Check an installation](docs/setup.md#operator-cli-and-redacted-diagnostics) | Inspect host health, a stopped database or an archive with a redacted report.                              |
| [Back up and recover](docs/recovery.md)                                      | Rehearse encrypted backups, upgrades and recovery from SQLite, D1 and object storage.                      |
| [Move your data](docs/cloud-archive.md)                                      | Export a space with its records and original files, then restore it on a different host.                   |

### Integrate an app

1. [Generate an app starter](docs/app-kit.md) and run its Python HTTP test on an empty installation. [Discover built-in manifests](docs/app-manifests.md) and [review actual authorizations](docs/authorizations.md) separately.
2. Reuse [collections](docs/collections.md), [reminders](docs/reminders.md), [time evidence](docs/history.md) and [repayment suggestions](docs/personal-views.md#reconcile-a-shared-purchase). Keep personal annotations in a private zone.
3. For documents, use the [offline file queue](docs/offline-assets.md) and [page-specific search evidence](docs/search.md#long-documents-and-page-references). A [resumable index job](docs/jobs.md) can schedule older records.
4. Before upgrading, [rehearse recovery](docs/upgrade-rehearsal.md) on a copy. Use the [compatibility matrix](docs/compatibility-matrix.md) to check historical contract reports.

### Review changes and troubleshoot

- [Compare app releases](docs/app-manifests.md), [review a new draft](docs/reviewed-drafts.md) and [link approved evidence](docs/business-links.md).
- [Inspect a long offline backlog](docs/offline.md#recover-a-long-offline-replica), [verify file downloads](docs/offline-assets.md#verified-node-download-cache) and [test repeated interruptions](docs/sync-simulation.md).
- [Run private diagnostics](docs/agent-diagnostics.md), [check local storage](docs/storage-report.md) or [export JSON, CSV and Markdown](docs/cloud-archive.md#export-open-formats-offline) from a verified zone archive.
- [Review rejected creations](docs/offline.md#drain-a-backlog-and-correct-rejected-creations), [schedule background work](docs/background-sync.md) and [lock a replica after access loss](docs/replica-revocation.md).
- [Register a projection](docs/projection-registration.md), [inspect detached annotations](docs/annotation-migration.md) and [check a zone archive](docs/zone-integrity.md).
- [Check device sync status](docs/background-sync.md#device-status-and-login-review) and [compare grants with recorded use](docs/privacy-review.md#compare-permissions-with-recorded-use).
- [Monitor a host](docs/upgrade-rehearsal.md#monitor-a-host) and [check a candidate release](docs/upgrade-rehearsal.md#check-a-release-before-scheduling-an-upgrade) against an installed revision.

### Consent and recovery

- [Explore reviewed relationships](docs/entities.md#explore-a-personal-knowledge-graph) and [check the evidence behind a selected answer](docs/memory-review.md#ask-about-explicitly-selected-decisions).
- [Compare selected timelines](docs/history.md#compare-selected-zones) and [review private memory claims](docs/memory-review.md) against the evidence the owner selected.
- [Inspect a model request](docs/cloud-ai.md#review-a-model-request-before-execution) before sending it or [preview a local follow-up](docs/local-automation.md) before adding it to sync.
- [Review access](docs/privacy-review.md) and [visit another personal cloud](docs/cloud-sharing.md#visit-multiple-homes-without-linking-accounts) with a separate guest session.
- [Verify the rollback archive](docs/upgrade-rehearsal.md#verify-the-rollback-point-before-cutover) against a stopped installation before switching versions.

## Get started

With Node.js 24.11+ and pnpm 12.30.1, start locally from a checkout. No AI key or database setup is required.

```sh
node scripts/start.mjs local --apply
```

Run it on [a computer, NAS or Cloudflare](docs/setup.md). Start with the storage defaults or choose an existing S3 bucket independently. Add optional AI through a private [.env](.env.example) or Worker secrets. Leave AI off to start.

### Let an agent set it up

Copy this into a coding agent with access to the repository.

> Set up Tupa for me. Read AGENTS.md, ask where I want it to run and whether I want local AI, hosted AI or neither. Tell me which permissions and secret names are needed. Show me the setup plan. Verify the service and leave the first account for me to create.

The [machine-readable planner](scripts/start.mjs) works before dependency installation. It can list [available targets](scripts/start/targets.mjs) with `node scripts/start.mjs --plan --json`.

## Extend Tupa

- **Data** · Define a namespaced record type with [a small schema](examples/reading.mjs). The server validates writes and exposes the schema to clients.
- **Storage** · Choose [metadata and file adapters](server/storage/contracts.ts) independently. The current metadata contract requires SQLite-compatible behavior.
- **Models** · Bind a model to a [task and protocol](docs/cloud-ai.md). Connect a local server, a gateway or your own adapter. Inference is off until configured.
- **Hosting** · Register a [deployment target](scripts/start/registry.mjs) to add it to the agent planner.

## How the service fits together

Apps and agents use the same permission checks. Keep records, original files and AI on different services if you like. The [portability guide](docs/portability.md) shows how to combine them.

![Technical overview of HTTP, MCP, access control, sync and independently configured storage and inference.](docs/architecture.svg)

<details>
<summary>Find a feature in the code</summary>

| What you want to understand                     | Source                                                                                                                                                                   | Guide                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| First account, login, sessions and recovery     | [Authentication](server/auth) · [Passkeys](server/auth/passkeys.ts)                                                                                                      | [Sign-in](docs/cloud-auth.md)                                    |
| Invite a friend, grant access or revoke it      | [Sharing](server/sharing) · [Guest listener](server/sharing/guest-listener.ts)                                                                                           | [Sharing and permissions](docs/cloud-sharing.md)                 |
| Store, edit, search and sync data               | [Records](server/records) · [Sync](server/records/sync.ts) · [Search](server/records/query.ts)                                                                           | [Data API](docs/protocol.md#api-and-isolation)                   |
| Upload files, serve downloads and count storage | [Assets](server/assets)                                                                                                                                                  | [Private files](docs/cloud-assets.md)                            |
| See exactly where information lives             | [SQLite and local files](server/storage/local.ts) · [D1 and R2](server/storage/cloudflare.ts) · [S3](server/storage/s3.ts) · [SQL migrations](server/storage/migrations) | [Storage lifecycle](docs/protocol.md#sync-and-storage-lifecycle) |
| Move data to another installation               | [Archive command](scripts/archive.mjs) · [Migration test](scripts/roundtrip.mjs)                                                                                         | [Export and restore](docs/cloud-archive.md)                      |
| Configure an AI provider                        | [AI](server/ai) · [Task contracts](server/ai/contracts.ts)                                                                                                               | [Provider options](docs/cloud-ai.md)                             |
| Connect an MCP client                           | [MCP](server/mcp)                                                                                                                                                        | [Permissions and tools](docs/cloud-mcp.md)                       |
| Find the built-in account and guest pages       | [Portal](server/portal) · [Translations](server/portal/translations.ts)                                                                                                  | [Guest access](docs/cloud-nas.md)                                |

</details>

## Verify another implementation

The [v1 conformance suite](conformance/v1/README.md) runs independently against any disposable server using Python 3.9+ and the standard library. Copy it out of this checkout to compare implementations. In this repository, `pnpm test:contract` starts temporary Node and Workers instances, runs the same cases on both and compares their reports. Set `PYTHON` to select an interpreter. Run `TUPA_CONTRACT_BUNDLE=../tupa-v1.zip pnpm test:contract` to [freeze a passing baseline](conformance/v1/README.md#freeze-a-verified-release) for a future rewrite.

Replay [older SDKs](docs/sync-simulation.md) and [frozen protocol releases](docs/compatibility-matrix.md) against a candidate. Generate [synthetic multi-app data](docs/synthetic-data.md) for larger experiments.

Try the [independent Python sync experiment](experiments/python-sync/README.md) to reuse a subset of these tests with a different backend. [Compare HTTP performance](docs/synthetic-data.md#compare-performance-over-http) on the same synthetic workload across revisions.

Use the separate [adapter suite](conformance/adapters/README.md) to replay synthetic storage, AI task and vector queries over a subprocess pipe. CI publishes both the passing HTTP suite and these adapter fixtures. See [how to test the installed storage drivers](docs/extensions.md#storage).

## Develop and deploy

- [HTTP entry point](server/api/app.ts) wires middleware and routes. A running instance publishes the [OpenAPI description](server/api/openapi.ts) at `/openapi.json`.
- [Node.js](server/runtime/node.ts) and [Workers](server/runtime/worker.ts) select the storage implementation. [Core contracts](server/core) keep business logic independent of the host.
- [Schemas](packages/schemas) define supported records and import formats. The [TypeScript SDK](packages/sdk) provides a client for the service. [Design tokens](packages/tokens) style the built-in portal.
- [Scripts](scripts) handle setup, builds, deployments and data transfer. [CI](.github/workflows/ci.yml) runs the checks and tests the container.

```sh
pnpm check
pnpm test
pnpm test:contract
node --test scripts/start.test.mjs scripts/archive.test.mjs scripts/recovery.test.mjs
pnpm build
python3 -I -B scripts/recovery-smoke.py
pnpm cloud:roundtrip
```

The round-trip test uses temporary accounts on local instances. Remote deployment is a separate [operator action](docs/setup.md#cloudflare).

## Application archive

The [archive branch](https://github.com/Zhangdroid/tupa/tree/archive) preserves [Trip](https://github.com/Zhangdroid/tupa/tree/archive/Trip), [Fitness](https://github.com/Zhangdroid/tupa/tree/archive/Fitness), the [website and Trip connector](https://github.com/Zhangdroid/tupa/tree/archive/apps), and the [React Native workspace](https://github.com/Zhangdroid/tupa/tree/archive/legacy/react-native).
