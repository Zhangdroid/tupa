# Show a public demo

The demo is a whole Tupa for people who want to look before they install anything. A visitor is signed in from the start, as the administrator of a server full of examples, and can use and change everything: the apps, their data, sharing, the bin, connected assistants, the server and the settings.

Nothing in it is real, and every page says so. The button at the bottom left opens a sheet that explains it, switches to other situations and starts over.

```sh
node scripts/deploy/demo.mjs start                                         # try it on this computer
TUPA_ORIGIN=https://demo.example.com node scripts/deploy/demo.mjs deploy   # the Worker tupa-demo
```

demo.tupa.one [goes out by itself](release.md) after a push to `main`. For a demo of your own, deploying needs `wrangler login` and a domain in the same Cloudflare account. It touches no other installation.

## How it works

The code of the real server runs in the browser of the visitor, as the service worker of the site, with SQLite in memory. The apps are the same ones that every server has and ask it as they would ask any other. So a new page, table or tool appears in the demo without any work, and nothing can be left behind.

- The site is only files. Cloudflare hands them out for free, and the Worker `tupa-demo` answers just the addresses that are no file, such as the page of one trip. There is no API, database, account or key behind it, so many visitors at once cost and slow down nothing.
- What a visitor changes is kept in their browser with IndexedDB, survives a reload and is never sent anywhere. On demo.tupa.one visitors and the names of used features, such as `invite`, are [counted](../../services/counts/README.md). Until they change something, the examples come anew each day, because they are planned around today.
- Weather, places, exchange rates and the answers of the assistant are made up in [world.ts](../../services/demo/src/world.ts) and [answers.ts](../../services/demo/src/answers.ts). Every answer says that it was written in advance. No shared quota is used and no model runs. Only some photos of the example trips load from Unsplash and Wikipedia.
- The browser inside another app often has no service workers. X on an iPhone opens links in one. There the page runs the same server in an ordinary worker and hands it every request. Where not even that works, the page says so and offers its address for another browser.

| Part                                                           | What it holds                                                                     |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [engine.ts](../../services/demo/src/engine.ts)                 | The server without a host. The developer site runs its examples on it too         |
| [worker.ts](../../services/demo/src/worker.ts)                 | Answers the pages, keeps the library, signs the visitor in                        |
| [stand-in.ts](../../packages/web/account/src/demo/stand-in.ts) | How the pages ask the server where there are no service workers                   |
| [features.ts](../../services/demo/src/features.ts)             | Names what was used, for the counts on demo.tupa.one                              |
| [prepare.ts](../../services/demo/src/prepare.ts)               | Writes the examples during the build, one library for each language               |
| [prepared.ts](../../services/demo/src/prepared.ts)             | Moves such a library to the day and the browser of the visitor                    |
| [welcome.ts](../../services/demo/src/welcome.ts)               | The first words, and what starts before the code of the app                       |
| [library.ts](../../services/demo/src/library.ts)               | Fills the server through its own API: samples of each app, people, links, the bin |
| [examples.ts](../../services/demo/src/examples.ts)             | The texts and files outside of the apps                                           |
| [situations.ts](../../services/demo/src/situations.ts)         | An ordinary day, a disk nearly full, something that fails, a new server and so on |
| [account/src/demo](../../packages/web/account/src/demo)        | The button, its sheet and all that the pages know about the demo                  |

### Why it opens fast

Writing the examples takes seconds, so the build does it through the API of the real server, at noon of its day. The browser fetches the finished database and moves it: a stamp of the server keeps its distance to now, and a day in a trip keeps its distance to today at the place of the trip. Photos and papers come when someone looks at them, and the reader for PDFs when one is added.

Until the page is there, it says that this is a demo. These words stand in the HTML, so they need no code. Measure a change with an empty browser profile, and remember that a computer without a graphics card draws the pictures slowly.

The photos in `services/demo/public/demo` come from [Poly Haven](https://polyhaven.com) and are in the public domain (CC0). The papers, the film and the tune were made for the demo.

## What a new feature needs

An app that follows the [new app guide](../build/new-app.md) appears with its own `addSamples`, and a new page of it works at once. Look at three things:

1. **Something to see.** A page without examples is empty here. Add them to `addSamples` of the app, or to the examples of the demo for what lies outside of an app. Include what is not going well.
2. **A way there.** A page that opens only through a link from someone else, such as an invitation, needs a visit in [lists.ts](../../packages/web/account/src/demo/lists.ts) and [people.ts](../../services/demo/src/people.ts).
3. **A made-up answer** when the server asks a new outside service or model.

`isDemo` from `@tupa/account/demo` is for telling the visitor something, never for leaving something out. A test lists every place that uses it, with the reason.

```sh
node scripts/build-web.mjs --demo
pnpm check:demo
pnpm check:demo --in-app   # without service workers
```

`check:demo` takes the list of pages from the routes of the apps and opens each of them in the demo, in every situation. It fails when nothing leads to a page, when a page sends the visitor somewhere else, when the server refuses something, and when words come from outside. `pnpm verify` runs it.

## A link to it

Where people post a link to the demo, it shows a card with a title, a sentence and a picture. The build with `--demo` writes them into the first page of each app, and no other server has them. An app without a picture of its own shows the one of the start page. Take the pictures again when the first screens change:

```sh
node scripts/build-web.mjs --demo && node scripts/ops/demo-previews.mjs
```

## What can't be shown

Nobody outside of the browser can reach this server. The code for a phone, an invitation and the address for ChatGPT or Claude therefore lead nowhere, and say so. The sheet of the demo shows what would come next.
