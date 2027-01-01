# Tupa

Tupa is building an open-source family of personal apps with a shared design system and a memory the user controls. Keep the experience consistent across apps and let people connect their data without buying a subscription for each task.

## Product decisions

- Self-hosting comes first. Every feature must work without a Tupa-operated service, license check, telemetry or paid unlock. Keep billing out of the protocol. Resource policies protect capacity, never limit records to sell upgrades.
- The user's own server is the single source of truth. Clients must read and edit offline, retain pending changes across restarts and reconcile through sync without losing unsent edits.
- Enforce explicit grants for cross-app and AI access. Isolate zones, scope temporary links and keep remote inference opt-in. Never log personal content or credentials.
- Keep hosts, storage and AI replaceable. CloudKit was a Trip prototype. Confine vendor SDKs to [adapters](docs/build/extensions.md), use portable defaults and preserve records and original files across export and restore.
- Keep old records readable. Use additive schema changes, append-only migrations and atomic writes for data and change events.

## Repository scope

Follow the [repository layout](docs/build/repository.md#repository-layout). Products live in `apps/<id>` with `web`, `ios`, `android` and product-specific `shared` files. Start with `pnpm new-app <path>` and follow the [steps](docs/build/new-app.md#steps). Websites and public infrastructure live in `services`. The self-hosted `server` exposes the API and serves web builds from `dist/web`.

Choose the scope of reusable code in `packages` by where it runs. Use `shared` for multiple platforms or runtimes, including the schemas, SDK and [design resources](packages/shared/design/README.md). Use `web`, `apple` or `android` for a single platform. Name the next directory by responsibility. Use `core` for client logic, `ui` for shared screens, `controls` for basic widgets and `map` for map rendering. In each product keep web logic in `web/core`, screens in `web/ui` and routes in `web/routes`.

Put a new guide in the matching [docs](docs/README.md) folder and add it to that index. Put operator tools in `scripts/ops` and end-to-end checks in `scripts/verify`.

## Share implementations across platforms

Use the [shared Rust core](docs/build/rust-core.md) for portable client logic across Web, iOS and Android. Sync and storage are the first P0. Check existing packages before adding logic. A shared protocol, schema or test suite alone still leaves separate implementations. Keep decisions such as sync ordering, retries, conflict handling and recovery in shared code that can run offline. Keep platform bindings thin for storage, networking, the secure store, background scheduling and native UI. Keep authorization checks on the server.

Share client presentation logic too. Compute screen state, ordering, action availability, validation and transitions between application states in Rust when they are portable. Bind the same decisions to each client. Keep layout, rendering, gestures, animation, accessibility, localized text and system integrations in the platform UI. Pass compact inputs across the boundary and avoid repeated calls inside render loops when one calculation can serve the screen.

For a platform-specific exception, explain the constraint and how to verify equivalent behavior. When fixing a defect in existing parallel code, cover every affected client and identify the next rule to extract. See the [P0 migration plan](docs/build/p0-handoff.md#one-client-sync-core).

## Interface and design

Before you give people something new to do or to choose, [write down why it works that way](docs/build/reasons.md) and what the other way would have been. Never ask for what the app can find out. Before you change anything a person sees, read the [design language](packages/shared/design/language.md). It is the only source for how Tupa looks, moves and speaks. Use its shared components, go through its checklist before you show the work, look at every screen on a phone, a MacBook and a very large screen (`pnpm check:screens`), and attach light and dark screenshots. Do not invent a decoration, color, icon or animation inside an app. Propose it to the project owner first. Before the owner sees a new app or a page that matters, a fresh [critic](docs/testing/critic.md) looks for its faults. When the owner points something out, look for it on every screen of every app and turn it into a check, so that nobody has to say it twice.

For every UI bug, including ones you catch yourself, [prevent the next occurrence](docs/build/repository.md#prevent-a-ui-regression). Name what must stay true, check other uses of the same component or behavior, and show that the check catches the defect and passes with the fix. For anything that needs human judgment, leave repeatable steps and say which devices you actually checked.

## How to work

1. Define the user-visible outcome and how to prove it. Trace the existing caller, data and permissions before editing. Check the working tree and preserve unrelated work.
2. Match evidence to the task. Reproduce bugs with a failing test when possible. Measure performance before and after on the same workload. For uncertain designs, run the smallest experiment that distinguishes the options.
3. Make the smallest coherent change. Prefer existing contracts. Prevent recurring mistakes with types, tests or CI before adding more instructions.
4. Review the final diff for unintended changes. Run `pnpm verify` before every push. It runs [the checks that match the change](docs/build/repository.md#check-a-change). GitHub Actions checks pull requests and every push to `main`, and puts the results and films of `main` on [dev.tupa.one](docs/testing/dev-site.md). About 30 minutes after a push to `main`, run `pnpm main-status` and fix or revert what you broke. When the checks pass there, the websites [release themselves](docs/operate/release.md). Never push to the branches `live` and `live-site`. Exercise the affected path, including a relevant failure case. For a new app or a larger change of what people see, [measure its speed](docs/testing/speed.md) on the most complex page first, on each platform it touches. For a feature that people see, write its [flow](docs/testing/flows.md) first and hand over the film. Without a flow in the [list](docs/testing/covered.md) it is not finished. Report what passed and what remains unverified.

Use English in the repository and Conventional Commits. Attribute agent-written commits to the agent that wrote them. For Codex use `Codex <codex@openai.com>` as author and committer, scoped to the commit command. Check both identities before pushing. Preserve human authorship when carrying forward someone else's work. Leave the user's Git configuration unchanged. Keep the history of `main` one straight line: [put your commits on top of it](docs/build/repository.md#push-to-main), never merge `main` into your branch and push that. Before release run the [release checks](docs/build/repository.md#check-a-change). For portability changes, verify affected hosts and exercise mixed storage with `node scripts/verify/roundtrip.mjs --s3` and local OCR with `node scripts/verify/memory-smoke.mjs` where relevant.

## Backend compatibility

Keep the [versioned conformance suite](conformance/v1/README.md) runnable outside this repository against any implementation. For public behavior changes and regressions, add independent HTTP or MCP cases with reviewed expectations. Keep SDK imports, database access, framework internals and host startup outside that suite. Retain implementation tests for races, failures and performance that require internal control. Run `pnpm test:contract` for protocol and permission changes.

For rewrites, run the same frozen suite from the baseline revision against both services and compare reports. Preserve existing cases. Document intentional contract changes separately and version incompatible behavior.

## Setting up Tupa for a user

Follow the [agent instructions](docs/operate/agent-setup.md), which tupa.one also serves at `/setup.md`. Start with a plan. Keep secrets out of chat. Confirm unapproved costs or public exposure before provisioning. Verify existing installations with `--check` and reserve smoke tests for disposable instances.
