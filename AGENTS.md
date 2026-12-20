# Tupa

## Setting up Tupa for a user

1. Read [the setup guide](docs/setup.md). Run `node scripts/start.mjs --plan --json` in the checkout. It uses only Node built-ins. If the target is already specified, use it. Otherwise ask in the user's language where Tupa should run. Use the returned choices. Honor independent storage choices. Otherwise use the host defaults. Recommend a local trial when the user wants to explore.
2. If AI is undecided, ask whether to skip AI, run it locally or use a paid service. Default to off. Ask which provider they already use only for hosted AI. Never ask the user to select protocols, SDKs or databases. Use the existing environment or preserve unrelated entries when editing a private root `.env`. Use `.env.example` as a guide. Keep secret values out of chat and commands. Use a secure secret input or let the user fill in the indicated key privately. Never print or commit the file.
3. Get a plan with `node scripts/start.mjs TARGET --plan --json`. Inspect the target requirements, objects.missing, ai.required, ai.missing and any ai.error. Override the shortcut for a plan with --ai NAME. Ask only for missing public fields. Repeat the plan after private input. For local AI verify the runtime and model availability separately. Confirm large downloads first. For example, Cloudflare needs a new hostname such as `tupa.your-subdomain.workers.dev`. Never ask for passwords, bootstrap keys, account tokens or recovery codes in chat.
4. Check the selected host and dependencies. A NAS command must run on the intended Docker host. If the NAS has Docker alone, use the Compose instructions. For Cloudflare, identify the intended account and let the user sign in to Wrangler if needed. Inspect existing installations before provisioning. Never point the first-install wizard at a live deployment.
5. Explain persistence, network exposure and any potential charges. Respect the user's existing authorization. For new public exposure or costs that the user has not approved, ask first. Execute the plan's `apply` array as separate arguments. Keep a foreground local server running. Leave tunnels and model providers disabled unless requested.
6. Verify with the same target and fields using `--check`. Report the URL, storage location and service status. The user completes account creation in their own browser. Tell them which private setup helper to run. Never open or publish a setup link in a chat, screenshot or log. Do not run `cloud:smoke` on a user's installation. It consumes first-owner setup.
7. For an existing installation, verify the configured origin and resource names before changes. Never rotate secrets or replace a database to get past a setup error. See [existing installations](docs/setup.md#existing-installations).

## Portability is a project requirement

Design for Windows, macOS, Linux, containers and constrained runtimes such as Workers. Use web standards and portable formats in shared code. OS-specific binaries, platform APIs and vendor SDKs belong in optional adapters. Add a portable default or an explicit capability check and a documented fallback. Never require an Apple framework, local GPU, cloud account or compiler for the baseline. Do not force a new language into the stack without a concrete benefit.

Select compute, metadata, objects, media decoding and each model task independently. Preserve the logical record, evidence and permissions across combinations. No silent remote fallback. Default to local indexing and require explicit approval for remote inference. Do not read unrelated environment keys or print credentials. Do not assume that loopback reaches the operator's desktop from a container or Worker.

Keep the import checks in server/core/portability.test.ts, the Windows smoke test and the local Workers and container tests passing. Exercise mixed backends with scripts/roundtrip.mjs --s3 and test Node OCR with scripts/memory-smoke.mjs. Report platform and capability gaps honestly.

## Self-hosting first

The user's self-hosted personal cloud is the single source of truth across devices and apps. Design clients for offline reads and writes. Persist pending edits across restarts and reconcile them through sync after reconnecting. Preserve unsynced work during refresh. Require explicit grants for cross-app memory and AI access.

CloudKit was an early Trip experiment. Keep storage and sync independent of any required vendor. All app features must be free to self-host. Never gate features or record counts behind payment. Operator resource policies still apply.

The [idea notebook](docs/ideas.md) contains proposals and experiments. Treat them as context, not implementation requirements or launch commitments.

All core capabilities must work without a Tupa account service, license check, subscription, telemetry endpoint or a vendor-operated control plane. Keep optional future hosting concerns outside the record schema, API, SDK and app UX. Use per-installation configuration for storage, credentials and resource policy. Preserve export and restore across operators. Read [the hosting boundary](docs/hosting.md) before changing isolation or resource policies.

## Developing Tupa

Tupa is a modular, self-hosted backend. Use the shared record envelope and [adapter contracts](docs/extensions.md). Choose drivers at the host boundary. Keep vendor names out of domain schemas and task definitions. New deployment adapters register once in `scripts/start/targets.mjs`.

Keep business rules independent of Cloudflare and Node. Storage adapters live in server/storage. Source records and original bytes must survive a change of provider. Indexes can be rebuilt. Clients keep local data and sync through the versioned API.

- Preserve zone isolation, append changes atomically, scope temporary links and never log credentials or document contents.
- Keep old versioned records readable. Prefer additive JSON changes. Append migrations for SQL structure changes and never rewrite an applied migration.
- Use platform APIs for simple tasks. Evaluate the maintenance cost of new dependencies. Use established cryptographic primitives.
- Keep third-party model calls opt-in. Tests use fixtures and mocked transports.
- Run pnpm check, pnpm test, node --test scripts/start.test.mjs scripts/archive.test.mjs and pnpm cloud:roundtrip before releasing. The roundtrip uses only ephemeral local data. Remote deployment is separate.

Keep server features in their named folders. Keep the SDK, record schemas and portal design tokens in packages. Use English throughout the repository and Conventional Commits.
