# Work in this repository

Start with the owner of the code. [Trip](../../apps/trip) shows a product on three platforms. The [server](../../server) is what people install. The [public services](../../services) run separately. [THIRD_PARTY.md](../../THIRD_PARTY.md) lists the fonts, data and pictures made by others. Add to it when you bring one in.

![Apps connect through the HTTP API or SDK, AI agents through MCP and guests by invitation. Tupa checks every request before it reaches records, files, search and sync. On the other side are the database (SQLite or D1), file storage (disk, R2 or S3) and optional AI models.](../architecture.svg)

## Repository layout

| Where                              | What belongs here                                                                                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [apps](../../apps)                 | One directory per product. [Home](../../apps/home) owns the root URL. Each other app owns its path.                                                       |
| [packages](../../packages)         | Libraries and resources used across products. Choose a group below.                                                                                       |
| [server](../../server)             | The self-hosted API, authorization, jobs, persistence and serving built web apps.                                                                         |
| [services](../../services)         | Public website (`site`), developer site (`dev`), browser demo (`demo`), counters (`counts`) and MCP relay (`relay`).                                      |
| [scripts](../../scripts/README.md) | Commands and automation. Build and setup entry points live here. Subdirectories group tasks such as deployment, release, verification and app generation. |
| [conformance](../../conformance)   | Independent protocol tests that run against any host.                                                                                                     |
| [examples](../../examples)         | Standalone examples for integration authors.                                                                                                              |
| [docs](../README.md)               | Guides by topic. Keep product decisions in that product's `APP.md`.                                                                                       |

### Where to put a change

Keep a feature used by one product in `apps/<id>`. Its `web/`, `ios/` and `android/` folders hold platform code. Its `shared/` folder holds that product's resources and reusable logic. For example, look in [Trip's web core](../../apps/trip/web/core) for a browser calculation and [Trip's shared files](../../apps/trip/shared) for sample trips. Follow the [app contract](new-app.md#app-structure-and-release-checks) when adding a product.

For reusable code, first ask where it runs. Use [shared](../../packages/shared) when multiple platforms or runtimes use it. For example, the server and clients use [schemas](../../packages/shared/schemas), and browsers and Node use the [SDK](../../packages/shared/sdk). The [sync core](../../packages/shared/sync-core), [messages](../../packages/shared/messages), [cities](../../packages/shared/cities), [upload formats](../../packages/shared/upload-formats), [speech model](../../packages/shared/spoken-language), [scenes](../../packages/shared/scenes) and [design resources](../../packages/shared/design) each serve multiple platforms. Check each package for its supported clients.

For a single platform, choose its directory and then the capability. Keep the platform name out of the capability name.

| Responsibility                          | Web                                     | Apple                                     | Android                                     |
| --------------------------------------- | --------------------------------------- | ----------------------------------------- | ------------------------------------------- |
| Records, time, uploads and client logic | [core](../../packages/web/core)         | [core](../../packages/apple/core)         | [core](../../packages/android/core)         |
| App frame, forms and shared screens     | [ui](../../packages/web/ui)             | [ui](../../packages/apple/ui)             | [ui](../../packages/android/ui)             |
| Basic widgets, styling and motion       | [controls](../../packages/web/controls) | [controls](../../packages/apple/controls) | [controls](../../packages/android/controls) |
| Map rendering                           | [map](../../packages/web/map)           | [map](../../packages/apple/map)           | [map](../../packages/android/map)           |

Directory names describe responsibilities. Keep existing import names and build identifiers stable. For example, [the Web manifest](../../packages/web/package.json) exports `core`, `ui` and `map` through `@tupa/app-web`. Apple controls build as `TupaUI` and the shared screens as `TupaAppUI`. The [preview](../../packages/web/controls-preview) demonstrates browser controls. The [store renderer](../../scripts/release/store) prepares release artwork.

For example, a change to sign-in could touch [browser UI](../../packages/web/account), [Swift UI](../../packages/apple/account), [Kotlin account logic](../../packages/android/core/src/main/kotlin/one/tupa/account) or [server authorization](../../server/auth). Keep permission decisions on the server.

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
| [assistant](../../server/assistant)     | The assistant inside the apps: keys, conversations and answers              |
| [tools](../../server/tools)             | What an AI may do with records, shared by the assistant and MCP             |
| [mcp](../../server/mcp)                 | The MCP endpoint for AI agents                                              |
| [jobs](../../server/jobs)               | Durable background queue and indexing                                       |
| [storage](../../server/storage)         | SQLite and disk, Cloudflare D1 and R2, S3, and the SQL migrations           |
| [web](../../server/web)                 | Serves the built web apps next to the API                                   |
| [runtime](../../server/runtime)         | Entry points for Node.js and Cloudflare Workers, and command-line tools     |

### Updating a checkout after the directory move

Git leaves ignored build output in old directories. If `pnpm check:apps` reports an unexpected path such as `packages/account`, inspect it with `git status --ignored --short -- packages/account` and list its contents, including hidden files. Move a retired directory outside the checkout only after confirming that it contains solely generated files such as `node_modules` and `dist`. Keep any source files or local work for review. A fresh worktree also avoids stale output. Run `pnpm install --frozen-lockfile` and `pnpm check:apps` again.

## Check a change

Run this before every push. GitHub does the same after each push to `main`, by the same rules, and shows the result on [dev.tupa.one](../testing/dev-site.md). A pull request gets the checks that match it from [CI](../../.github/workflows/ci.yml).

```sh
pnpm verify                  # the checks that match the change
TUPA_VERIFY_JOBS=2 pnpm verify  # run at most two checks at a time on a busy host
pnpm verify --all            # everything, before a release
```

It compares the working tree with `origin/main`, so fetch first. Every change checks [app structure and store metadata](new-app.md#app-structure-and-release-checks) as well as format, lint and types. The pre-push hook checks the committed snapshot going to main. [App standards](../../.github/workflows/apps.yml) runs independently for every pull request and push to `main` or `check/**`, including pushes the Report queue skips. The rules for `main` require `App structure and store metadata` from GitHub Actions. The rest depends on what the change can break:

| Changed                                                   | Checked                                                                                                                |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `apps/*/store`, `scripts/release/store`, GitHub workflows | Operator and release tests. Store copy alone triggers no Web deployment.                                               |
| `apps/trip/web`                                           | Trip in a browser: tests, [every screen](new-app.md#before-you-show-it), flow and button, [speed](../testing/speed.md) |
| `apps/trip/android`                                       | Trip for Android. `apps/trip/shared` counts for every platform                                                         |
| A package or a part of the design                         | Every app and website that is built from it                                                                            |
| `server`, `conformance` and the scripts for operators     | The backend, the unit tests of apps that start the real server, and each page of the home page and of a new app        |
| `packages/shared/schemas` and `packages/shared/sdk`       | The backend and every app                                                                                              |
| A unit test of an app or a package                        | The unit tests there                                                                                                   |
| A guide                                                   | The site for developers, which is made from it                                                                         |
| The lockfile, shared settings, a file that no rule knows  | Everything                                                                                                             |

Each change of an app or of the backend also builds the container, which is what people install.

The rules are in [affected.mjs](../../scripts/verify/affected.mjs), for this command and for GitHub. A new app needs no entry: its folder says what it is, and its `package.json` what it is built from. A new kind of file in another place needs a rule. Until then it starts everything, and `pnpm verify` says so. Rules can miss something, so once a day [everything runs](../testing/dev-site.md). `--backend` and `--frontend` choose a side, and `--site` everything that looks at the website.

The last lines name the checks that could not run, with the reason. They need Docker, `restic`, `poppler-utils`, Chrome or the full Git history. The installer check uses the last commit, so commit before the final run.

On GitHub the checks run on two computers: `--group pages` opens pages in a browser, which needs a whole one without a graphics card, and `--group code` runs the rest.

To run one side or everything on GitHub, start CI by hand: Actions, CI, Run workflow. Use it for a release, or when a check that matters could not run locally. Use only standard runners in a workflow. They cost nothing in a public repository, larger ones do.

`pnpm main-status` says whether `main` is sound. When it is not, it names what failed and every commit since everything passed. Whoever pushes looks about half an hour later, and mends or takes back what they broke. Nothing is released before.

### Prevent a UI regression

Write down the action, the condition that exposes the fault and the result a person should still get. Start with the smallest example that fails. Make the fix in the shared component when it owns the behavior. Search its other uses, including equivalent controls on other platforms.

| What can go wrong                                                         | Where to check it                                                                                                                                                                           |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A label wraps, a row drifts or a target shrinks                           | Use [screen rules](../../scripts/verify/screen-rules.mjs) for a rule that holds across apps. Run `pnpm check:screens` with narrow widths and long translations.                             |
| A control flashes or jumps only between two good frames                   | Use [motion rules](../../scripts/verify/motion-rules.mjs) for shared behavior. Sample frames through the change, including a quick reversal. Check the final state with reduced motion too. |
| The fault needs particular data, a date or two actions in the wrong order | Recreate those conditions in an isolated [demo check](../../scripts/verify/demo.mjs). Verify the destination and the saved content after the action. Keep fixtures local to the test.       |

Run the same check before and after the fix. If the fix already landed, temporarily reproduce the fault in an isolated build and confirm the check fails for the intended reason. Include the command and both outcomes in the handoff. For example, after building the demo, `pnpm check:demo home money note` exercises delayed previews, a change of year and Back during a save. Repeat with `--in-app` to cover browsers without service workers.

A passing check cannot tell whether a transition feels natural. For anything still judged by eye, record the starting state, device, action and expected result with a short film or paired screenshots. Identify untested clients explicitly.

## Push to main

The history of `main` is one straight line, in which each commit is one change with a clear message. So bring your own commits on top of it, instead of merging `main` into your branch:

```sh
git pull --rebase origin main    # your commits move to the top
pnpm verify                      # they changed, so check again what they affect
candidate=$(git rev-parse HEAD)
git push origin "${candidate}:refs/heads/check/$candidate"
# Wait for App standards on check/$candidate to pass before continuing.
git push origin "${candidate}:refs/heads/main"
git push origin --delete "check/$candidate"
```

The temporary branch only runs [App standards](../../.github/workflows/apps.yml). Check its result in GitHub Actions. A failed check or an unchecked commit cannot advance `main`. Delete the temporary branch after the push, or when abandoning that candidate. When someone else was faster, rebase and run the checks again for the new commit. Join small steps into one or two commits before the push, for example with `git reset --soft origin/main` and one new commit. A pull request lands as one commit by itself. What is on `main` stays as it is, so never force a push there.

`pnpm verify` stops at a merge commit. It also switches on a [hook](../../scripts/hooks/pre-push) in your clone, with which Git refuses to push one to `main`.

## Develop and deploy

```sh
pnpm install
pnpm check                   # format, lint and types
pnpm test                    # unit and integration tests
pnpm test:contract           # protocol tests on Node.js and Workers
pnpm build                   # bundle the server into dist/
```

The websites of Tupa [release themselves](../operate/release.md) after a push to `main`. Deploying a server of your own is a separate [operator action](../operate/setup.md#cloudflare).

- Make an app with screens: [new app guide](new-app.md)
- Add a record type, storage service, AI model or host: [extension guide](extensions.md)
- Build a client: [app starter](app-kit.md) and [Trip example](trip.md)
- Decisions and working rules for contributors and agents: [AGENTS.md](../../AGENTS.md)
