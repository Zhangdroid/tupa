# Show the tests to everyone: dev.tupa.one

[dev.tupa.one](https://dev.tupa.one) shows how Tupa is built and tested: a film of each feature with its steps, every screen in light and dark, how much code the tests run, every run, and these guides. It is for people who want to know how much they can trust the project, and for those who work on it.

## What runs by itself

The workflow [Report](../../.github/workflows/report.yml) starts after each push to `main` and once a night. It runs `pnpm report`, builds the pages from the same commit and publishes both. A failed check is published too, and holds back the [release of the websites](../operate/release.md). While one run is under way, only the newest commit waits for the next.

Nothing has to be kept secret in the repository. GitHub signs a ticket that says which repository, branch and event the workflow belongs to, and the site checks it. It accepts `push`, `schedule` and `workflow_dispatch` on `main`, and never a pull request.

## Publish a run of your own computer

```sh
pnpm report                                          # every check, films and pictures
pnpm report --frontend                               # one side
node scripts/dev-site.mjs start dist/report/<id>     # look at it first, at http://127.0.0.1:8788
node scripts/dev-site.mjs publish dist/report/<id>
```

Needs `ffmpeg` and Chrome besides what [`pnpm verify`](../build/repository.md#check-a-change) needs. A report from another branch, or with changes that are not committed, is listed as unfinished work and never says how Tupa is doing.

The key is in `~/.config/tupa/report-key` or `TUPA_REPORT_KEY`. The computer that deployed the site has it. It can only add results and pages to this site.

A film that was made elsewhere, such as on the [iPhone simulator](flows.md#play-it-on-the-iphone-simulator), needs a folder with `report.json` and its frames, as [film.mjs](../../scripts/verify/film.mjs) reads it:

```sh
pnpm report --films /tmp/films
```

It appears beside the film of the browser, under the same feature.

## What a report holds

`dist/report/<id>` has one `run.json`, described in [report.ts](../../apps/dev/src/report.ts), next to its films (`.mp4`) and pictures (`.webp`). Everything comes from the same run: the film is the one in which the flow passed or failed.

- **Everyone can read it.** Only made-up data may appear. The flows and pictures use the examples of the demo or a new server. Paths of the computer are taken out.
- The number for the code counts lines that `vp test` ran. Files without a test count with zero.
- The last 40 runs are kept, and older ones as long as they hold the newest film of a feature.

## The site itself

The pages are in [apps/dev](../../apps/dev). The build takes the guides from [docs/README.md](../README.md), the features from [covered.md](covered.md) and the flows from `apps/*/flows`, so there is nothing to copy. A test fails when a flow is missing in the list, or when a check of `pnpm verify` has no sentence in `apps/dev/src/content.ts`.

A small Worker, `tupa-dev`, serves the pages and reports from one R2 bucket. Only a change of `apps/dev/src/worker` needs a deployment, which [happens by itself](../operate/release.md) too. By hand, from a computer where Wrangler is signed in:

```sh
node scripts/dev-site.mjs deploy
node scripts/dev-site.mjs publish site
```

The first deployment also makes the bucket and the key. For a copy of the project, set `TUPA_ORIGIN` and the number of the repository in `TUPA_REPOSITORY_ID`.
