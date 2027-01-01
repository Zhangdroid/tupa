# Release the websites

Three workflows follow `main`. [Website](../../.github/workflows/site.yml) publishes the public website. [Web releases](../../.github/workflows/web-release.yml) checks the hosted apps. [Report](../../.github/workflows/report.yml) still runs the full set of checks affected by a push and gates iOS and Android releases. A performance failure in Report no longer holds back a working demo.

## Hosted apps

The demo build and browser checks run in parallel with the server tests, the Node and Workers contract, a storage round trip and checks for supporting services. Their results are independent. A failed server check holds back Sandbox, My and Review while a verified demo can ship. A failed demo check leaves the checked servers eligible.

GitHub sends Cloudflare one deployment request on `live`. This branch contains the exact source tree from the checked revision of `main`. A separate commit records the source SHA, successful checks and the ID of the Apple query. A retry can therefore release a previously frozen site without changing `main`. Never push to `live` or `live-site` by hand.

[release.mjs](../../scripts/release.mjs) verifies the source tree and checks each Worker's deployed revision. Only eligible sites with changes deploy. The deployment message and the version in each web app identify the source commit. The deployer checks the inventory, app ID and version on every page. If a rollout fails these checks, the Worker rolls back unless a different deployment has taken its place.

The **Verify deployed apps** job waits for the Cloudflare build on the exact deployment request. It then reads each site's public `/web-apps.json`, checks every app route and tests server health. The job summary distinguishes an intentional Review freeze from a failed check. A delayed or missing provider result fails verification. During continuous pushes, the running checks can publish an intermediate revision while the newest push waits. It must still belong to the history of `main` and advance the last deployment request. A retry can publish only the current head.

To check the four hosted installations without signing in, run `node scripts/release/status.mjs` from an up-to-date checkout with full Git history. Add `--json` for machine-readable results. The command compares each build with local HEAD. An older build is current for its site when only unrelated files changed and appears as `unchanged`. A standalone check does not query Apple or assume a stale installation is intentionally frozen.

### My

Sandbox goes first. My needs a healthy Sandbox with the expected apps and a verified revision on every route, an existing Worker version to roll back to, a matching D1 migration history and a D1 Time Travel recovery bookmark. The build log records the time and bookmark before migration. Only simple additive migrations run automatically. Review other migrations separately. Rollback restores the Worker and keeps new writes. Before any database recovery, preserve newer data and follow the [recovery guide](recovery.md). A D1 restore point covers the database. Keep separate backups of R2 objects.

### Review

A [pinned reader](../../.github/workflows/review-query.yml) checks App Store Connect for all Tupa apps. Waiting, active, unresolved, canceling or completing submissions freeze the shared server. So do incomplete results, errors and unknown states. The deployer rechecks the decision from the protected tag immediately before deployment, rejects results older than 15 minutes and stops if an iOS release has intervened. No keys are passed to `main`. A scheduled run checks for pending installations every two hours. To retry earlier, run Web releases on `main`.

## The short way for the website

tupa.one does not wait for the apps and the server. The workflow [Website](../../.github/workflows/site.yml) starts with each push too. If the website or a part of the design that it uses changed since it last went out, it runs `pnpm verify --site`: every check that looks at the website, and none of the others. Then it moves the branch `live-site`, from which only tupa.one is released. That takes about 6 minutes, and up to 10 when the push before is still being checked.

The apps page enables a link only when the current Demo deployment lists its ID. During a rollout, pending apps have no link. If the list cannot be read, the page shows the Web status as unknown.

| Site             | Worker           | Goes out                                                         |
| ---------------- | ---------------- | ---------------------------------------------------------------- |
| tupa.one         | `tupa-site`      | by itself                                                        |
| demo.tupa.one    | `tupa-demo`      | by itself                                                        |
| sandbox.tupa.one | `tupa-sandbox`   | by itself. Accounts, records and keys stay                       |
| counts.tupa.one  | `tupa-counts`    | by itself. What it has counted stays                             |
| mcp.tupa.one/my  | `tupa-relay`     | by itself. A key at Cloudflare keeps connections alive           |
| dev.tupa.one     | `tupa-dev`       | by itself. Its pages and results come from the workflow directly |
| review.tupa.one  | `tupa-review`    | automatically when Apple review is clear                         |
| my.tupa.one      | `tupa-cloud-dev` | after Sandbox, migration and recovery checks                     |

Which files belong to which site is in [targets.mjs](../../scripts/release/targets.mjs). A new web app needs nothing: it goes out with the demo and the sandbox.

## By hand

From a clean clone, on a computer where Wrangler is signed in:

```sh
node scripts/release.mjs --plan    # what it would do
node scripts/release.mjs           # changed sites except My and Review
node scripts/release.mjs demo      # this one, changed or not
node scripts/release.mjs my        # the server with real records
gh workflow run web-release.yml --ref main  # retry all eligible sites including Review
```

A deployment made in another way has no note of its commit. The next release then brings that site back to `main`.

## The server for reviewers

App Review signs in at review.tupa.one. It is a usual server, not a sandbox, because anyone who signs in to a sandbox can erase it.

```sh
node scripts/deploy/review.mjs deploy    # initial provisioning only, before the first review
node scripts/deploy/review.mjs trips     # makes the accounts that are missing and renews the example trips
node scripts/deploy/review.mjs home      # the same for the main app, with photos, files and notes
```

Run `trips` again shortly before a submission. One trip is then under way for the next seven days and one is coming up. The email and password of the reviewer are in `~/.tupa/review.json` on that computer, and never in the repository. The main app has a reviewer of its own in `~/.tupa/review-home.json`, so preparing one review never touches the other. `trips` replaces trips that a reviewer may be looking at: do not run it for an app that is in review.

## Go back

Open the Worker in the Cloudflare dashboard, then Deployments, and choose the version before. Or run `wrangler rollback <version> --name <worker>`. Then revert the change on `main`, or the next release brings it again. A database keeps its new columns. Migrations only add, so the older version can live with them.

## How Cloudflare is set up

Two Workers are connected to the repository under Settings, Builds, because each can watch one branch. `tupa-demo` releases every site except the website, so these share one build:

| Setting                        | `tupa-site`                            | `tupa-demo`                           |
| ------------------------------ | -------------------------------------- | ------------------------------------- |
| Branch                         | `live-site`                            | `live`                                |
| Builds for other branches      | off                                    | off                                   |
| Build command                  | none                                   | none                                  |
| Deploy command                 | `node scripts/release.mjs --only site` | `node scripts/release.mjs --but site` |
| Permissions added to its token | D1: Edit                               | the same token                        |

Leave the builds for other branches off. They would run the code of any branch with a token that may deploy.

Cloudflare makes and keeps the token. The one it makes by itself cannot change databases, which the sandbox needs. A pull request never starts a build here.
