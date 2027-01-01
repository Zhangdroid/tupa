# The developer site: dev.tupa.one

[dev.tupa.one](https://dev.tupa.one) is the site for developers. It holds the [first steps, the API and the guides](#the-pages), and shows how Tupa is tested: a film of each feature with its steps, every screen in light and dark, how much code the tests run, and every run. It is for people who build on Tupa, for those who want to know how much they can trust the project, and for those who work on it.

## What runs by itself

The workflow [Report](../../.github/workflows/report.yml) starts after each push to `main`. It runs `pnpm report`, builds the pages from the same commit and publishes both. A push starts only [what it can break](../build/repository.md#check-a-change). The first push after 11:17 UTC, at night in America, runs everything, and so does a start by hand. A run is planned for that minute too, but GitHub may leave it out. A failed check is published too, and holds back mobile releases. The [websites](../operate/release.md) have separate checks. While one run is under way, only the newest commit waits for the next.

A push is compared with the last commit that passed, not with the one before. So what failed, and what nobody ran because pushes came fast, is checked again until it passes. When the run of everything fails, each push runs everything until it is mended. [plan.mjs](../../scripts/verify/plan.mjs) decides this, and how many computers share the work. `node scripts/verify/plan.mjs <commit>` shows what a change since then would start.

What did not run keeps its last result. The report takes it from the run of the commit it was compared with, and the site says which one that is. A film stays until its feature is filmed again.

Nothing has to be kept secret in the repository. GitHub signs a ticket that says which repository, branch and event the workflow belongs to, and the site checks it. It accepts `push`, `schedule` and `workflow_dispatch` on `main`, and never a pull request.

The workflow [App status](../../.github/workflows/app-status.yml) uses the same ticket to leave `data/apps.json` here after every push to `main`. The [list of apps](../../services/site/README.md#the-list-of-apps) on tupa.one reads it.

## Publish a run of your own computer

```sh
pnpm report                                          # every check, films and pictures
pnpm report --frontend                               # one side
node scripts/deploy/dev-site.mjs start dist/report/<id>     # look at it first, at http://127.0.0.1:8788
node scripts/deploy/dev-site.mjs publish dist/report/<id>
```

Needs `ffmpeg` and Chrome besides what [`pnpm verify`](../build/repository.md#check-a-change) needs. A report from another branch, or with changes that are not committed, is listed as unfinished work and never says how Tupa is doing.

The key is in `~/.config/tupa/report-key` or `TUPA_REPORT_KEY`. The computer that deployed the site has it. It can only add results and pages to this site.

A film that was made elsewhere, such as on a [phone](flows.md#play-it-on-a-phone), needs a folder with `report.json` and its frames, as [film.mjs](../../scripts/verify/film.mjs) reads it:

```sh
pnpm report --films /tmp/films
```

It appears beside the film of the browser, under the same feature.

## What a report holds

`dist/report/<id>` has one `run.json`, described in [report.ts](../../services/dev/src/report.ts), next to its films (`.mp4`) and pictures (`.webp`). Everything comes from the same run: the film is the one in which the flow passed or failed.

- **Everyone can read it.** Only made-up data may appear. The flows and pictures use the examples of the demo or a new server. Paths of the computer are taken out.
- **Each result belongs to one platform.** Web, iOS and Android have apps of their own, which look different. A film and a picture name theirs, without a name it is a page in a browser. The site says “Not tested” for everything a platform has no result for.
- A run that names `platforms` tested only those, such as one with simulators. It never says how Tupa as a whole is doing.
- The number for the code counts lines that `vp test` ran. Files without a test count with zero.
- The last 40 runs are kept, and older ones as long as they hold the newest film of a feature.

## The site itself

### The pages

| Part     | What it shows                                                                       | Where it comes from                                                                          |
| -------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Start    | From nothing to a first record                                                      | `services/dev/src/pages/start.tsx`. Type the commands into a new folder when you change them |
| API      | Every request with its values, an example, and code for curl, JavaScript and Python | `/openapi.json` of a real server, with the words of `server/api/reference.ts`                |
| AI tools | Part of the API. What an assistant can call, each with a call to try                | `tools/list` of the same server, with the sentences of `services/dev/src/content.ts`         |
| Guides   | This folder                                                                         | [docs/README.md](../README.md)                                                               |
| Quality  | Films, screens, coverage and runs                                                   | The reports                                                                                  |
| Changes  | Features and fixes by day                                                           | `feat` and `fix` commits on `main`                                                           |

**Try it** starts the server code in the page itself, with SQLite in memory and a made-up library. No request leaves the page, and leaving it forgets everything. So nobody needs an account, and no server has to answer to another site.

A new route needs one line in [reference.ts](../../server/api/reference.ts), and a test says so when it is missing. Give it an example in [samples.ts](../../services/dev/src/live/samples.ts) if it works without a model, a mail or another server. The test of the examples sends each one.

A new tool for assistants needs a sentence in both languages in `content.ts`, a group in [tools.ts](../../services/dev/src/tools.ts) and a call in `samples.ts`. A test names what is missing.

The logo that moves into the navigation, and the footer, are those of tupa.one: `@tupa/controls/site`.

`/openapi.json` is the description for tools that generate clients, and `/llms.txt` an index for assistants.

### Behind the pages

The pages are in [services/dev](../../services/dev). The build takes the guides from [docs/README.md](../README.md), the features from [covered.md](covered.md) and the flows from `apps/*/flows`, so there is nothing to copy. A test fails when a flow is missing in the list, or when a check of `pnpm verify` has no sentence in `services/dev/src/content.ts`.

A small Worker, `tupa-dev`, serves the pages and reports from one R2 bucket. Files are uploaded many at a time, because every request counts against what the plan of the account allows in a day. Only a change of `services/dev/src/worker` needs a deployment, which [happens by itself](../operate/release.md) too. By hand, from a computer where Wrangler is signed in:

```sh
node scripts/deploy/dev-site.mjs deploy
node scripts/deploy/dev-site.mjs publish site
```

The first deployment also makes the bucket and the key. For a copy of the project, set `TUPA_ORIGIN` and the number of the repository in `TUPA_REPOSITORY_ID`.
