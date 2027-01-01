# Release the websites

A push to `main` releases itself. Nobody has to deploy anything, and the repository holds no key.

1. The workflow [Report](../../.github/workflows/report.yml) runs [every check that the push can break](../build/repository.md#check-a-change). When one fails, nothing is released, and the next push has to pass it too. A film that failed holds nothing up.
2. When they pass, it moves the branch `live` ahead to that commit. Never push to `live` or `live-site` yourself.
3. Cloudflare watches both, builds what is new and runs [release.mjs](../../scripts/release.mjs). For each site it compares the commit that is live with the new one, and deploys only what changed. A site that someone brought to a newer commit by hand stays as it is.
4. It opens the site and checks the built `web-apps.json` and each app’s ID and revision on deployments with web apps. A 200 response with the Home page at another app’s address fails the check. If one is wrong after two minutes, the version before comes back and the build fails.

This takes about 10 minutes for a change of the server and 25 for one of all apps. While a run is under way, only the newest commit waits for the next.

## The short way for the website

tupa.one does not wait for the apps and the server. The workflow [Website](../../.github/workflows/site.yml) starts with each push too. If the website or a part of the design that it uses changed since it last went out, it runs `pnpm verify --site`: every check that looks at the website, and none of the others. Then it moves the branch `live-site`, from which only tupa.one is released. That takes about 6 minutes, and up to 10 when the push before is still being checked.

The apps page enables a link only when the current Demo deployment lists its ID. During a rollout, pending apps have no link. If the list cannot be read, the page shows the Web status as unknown.

The runs of this workflow follow one another, both branches only move ahead, and release.mjs leaves a newer website alone. So an older commit never replaces a newer one. The other way would have been one run for all sites that waits for less. But a branch stands for one commit, and `live` may only say that a commit passed when all of it did.

| Site             | Worker           | Goes out                                                         |
| ---------------- | ---------------- | ---------------------------------------------------------------- |
| tupa.one         | `tupa-site`      | by itself                                                        |
| demo.tupa.one    | `tupa-demo`      | by itself                                                        |
| sandbox.tupa.one | `tupa-sandbox`   | by itself. Accounts, records and keys stay                       |
| counts.tupa.one  | `tupa-counts`    | by itself. What it has counted stays                             |
| mcp.tupa.one/my  | `tupa-relay`     | by itself. A key at Cloudflare keeps connections alive           |
| dev.tupa.one     | `tupa-dev`       | by itself. Its pages and results come from the workflow directly |
| review.tupa.one  | `tupa-review`    | only when someone names it, so it stays the same during a review |
| my.tupa.one      | `tupa-cloud-dev` | only when someone names it, because it holds real records        |

Which files belong to which site is in [targets.mjs](../../scripts/release/targets.mjs). A new web app needs nothing: it goes out with the demo and the sandbox.

## By hand

From a clean clone, on a computer where Wrangler is signed in:

```sh
node scripts/release.mjs --plan    # what it would do
node scripts/release.mjs           # every site that changed
node scripts/release.mjs demo      # this one, changed or not
node scripts/release.mjs my        # the server with real records
node scripts/release.mjs review    # the server for reviewers of the App Store
```

A deployment made in another way has no note of its commit. The next release then brings that site back to `main`.

## The server for reviewers

App Review signs in at review.tupa.one. It is a usual server, not a sandbox, because anyone who signs in to a sandbox can erase it.

```sh
node scripts/review.mjs deploy    # the first time: creates what is missing, then deploys
node scripts/review.mjs trips     # makes the accounts that are missing and renews the example trips
node scripts/review.mjs home      # the same for the main app, with photos, files and notes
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
