# Release the websites

A push to `main` releases itself. Nobody has to deploy anything, and the repository holds no key.

1. The workflow [Report](../../.github/workflows/report.yml) runs [every check that the push can break](../build/repository.md#check-a-change). When one fails, nothing is released, and the next push has to pass it too. A film that failed holds nothing up.
2. When they pass, it moves the branch `live` ahead to that commit. Never push to `live` yourself.
3. Cloudflare watches `live`, builds it and runs [release.mjs](../../scripts/release.mjs). For each site it compares the commit that is live with the new one, and deploys only what changed. A site that someone brought to a newer commit by hand stays as it is.
4. It opens the site and looks at a few pages. If one is wrong after two minutes, the version before comes back and the build fails.

This takes about 10 minutes for a change of the server and 25 for one of all apps. While a run is under way, only the newest commit waits for the next.

| Site             | Worker           | Goes out                                                         |
| ---------------- | ---------------- | ---------------------------------------------------------------- |
| tupa.one         | `tupa-site`      | by itself                                                        |
| demo.tupa.one    | `tupa-demo`      | by itself                                                        |
| sandbox.tupa.one | `tupa-sandbox`   | by itself. Accounts, records and keys stay                       |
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

One Worker, `tupa-site`, is connected to the repository under Settings, Builds. It releases all sites, so they share one build and one set of settings:

| Setting                        | Value                      |
| ------------------------------ | -------------------------- |
| Branch                         | `live`                     |
| Builds for other branches      | off                        |
| Build command                  | none                       |
| Deploy command                 | `node scripts/release.mjs` |
| Permissions added to its token | D1: Edit                   |

Cloudflare makes and keeps the token. The one it makes by itself cannot change databases, which the sandbox needs. A pull request never starts a build here.
