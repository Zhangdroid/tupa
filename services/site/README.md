# tupa.one

The website of Tupa: the home page, the [list of apps](#the-list-of-apps), the [docs](#the-docs), support, the policies and the page that shows import links. React and TypeScript. The home page has the first scene, the server models and the wall of windows drawn in WebGL2.

```sh
pnpm install
pnpm --filter @tupa/site dev
pnpm --filter @tupa/site build   # writes dist/, which runs at any address
```

- `src/content.ts` holds all text. English is the default and Chinese is a translation. The words inside the drawn cards are in `src/scene/atlas.ts`.
- After changing any text, run `python3 scripts/font.py` so the small font files keep every character.
- `src/pages` holds the other pages. The build writes their English text into the HTML, so it can be read without JavaScript. A browser that asks for Chinese gets the translation.
- When an app starts or stops asking a service for something, change `src/pages/privacy.tsx` and its date in the same release.
- Import links that the connector gave out must always open. `src/pages/link.test.ts` has one of each version.
- `vp build --mode preview` makes a copy whose links work from any folder. Deploy only the plain build.
- `src/scene` draws, and `src/sections` holds the page. Every scene lowers its detail on slow devices and stands still with `prefers-reduced-motion`.
- `/setup.md` is [the guide for AI agents](../../docs/operate/agent-setup.md), copied when the site is built. Deploy the site after you change it.
- The names in the wall of windows are ideas, except Trip. Do not show an app as finished before it is.

## The story of the home page

Someone who has never heard of Tupa should know what it is before they read what is good about it: things lie scattered, then one sentence says what Tupa is, with the demo and Install. Then one plan goes the whole way: someone adds it in the real app, it flies into its room in the house, and Claude and ChatGPT answer with it. Only after that come where it lives and more apps. The first screen has no buttons, because nobody can want something that has not been named yet.

Nothing on the first screen says that the page goes on. Someone who arrives and does nothing for a moment is taken to the second screen, once. The other way was a sign that points down, which the owner did not want. Whoever scrolls, touches, presses a key, comes back or wants less motion is never moved. `src/scene/lead.ts` does this.

The part with the plan follows the scroll, forwards and backwards (`src/scene/story.ts`). It is always one move of the person and never plays past them. The other way was a film that runs by itself, but then people wait or miss it. Only what happens on the screen of a phone is a film, because typing has its own pace. The page is laid out as it stands at the end, so without motion, or in a very low window, the three things simply stand side by side. The two talks at its end are drawn, not screenshots, with words that people have really used to call Tupa there. Most people will ask in the AI they already have, so these stand in front, and the assistant inside Tupa is only named. This part once had a screen of its own with switches for what an AI may do. That told the same thing twice and made the page longer, so one sentence and a link remain, and `#agents` still leads there. The film in `src/films` comes from the real app: `node services/site/scripts/shots.mjs story` takes it again, which needs `ffmpeg`. Afterwards look whether `PLAN` in `src/sections/What.tsx` still names the place of the new plan.

## The navigation

Every page has the same one, `src/sections/Nav.tsx`: Apps, Install, Docs and the mark of GitHub. It marks the page someone is on, and nothing on the home page. On a phone it is at the bottom.

Why it works this way:

- **Someone wants to** find one thing about Tupa, and know what a press will do before they press.
- **Ways:** (A) Product and Install scroll inside the home page, Apps and Docs open pages. Nothing to build, but the same row of words does two different things, and from a page of the docs both bring back the whole home page. (B) Every word opens a page of its own, and the logo leads home.
- **Chosen:** B. Product was only a second name for the logo. Install became a page, because it is a choice between places with a price, which the last part of the home page could not show. That part stays as the invitation and leads there.
- **Ten times more:** a new app goes into the list behind Apps, a way to install becomes a line on Install. The navigation stays as it is.

The rest of the rules:

- These four places are the most it may have, each one that many people look for. A place that is only a part of a page does not belong here.
- Install hands over the letter for an AI first. The places come below it, smaller, because the AI asks for one anyway. Say that Tupa is free and open source, and write every price as paid to its provider. The commands stay in the docs, and it links to those of the chosen place.
- Apps leads to the [list of apps](#the-list-of-apps). A new app appears there by itself, may get a page of its own at `/apps/<name>` later, and never gets a place in the navigation.
- The demo has its place on the second screen, next to Install, once it is clear what Tupa is, and in the Apps part. It is not in the navigation.
- News, such as a blog and a list of changes, shares one page and starts in the footer.
- dev.tupa.one, the site for developers, is in the footer, in the overview of the docs and on their page for developers. Details for developers belong there, so the docs keep them short.
- Support and the policies are in the footer only. Their addresses stay, because stores and connector listings point to them.
- The contents of the docs stand at the left of a page, and fold away above the text on a phone.
- From one page to another someone walks through a lit door: it stands up in the page they leave, and opens onto the new one. On the first screen of the home page, it is the arch in the picture. The way home goes back out: the page steps away and shrinks into the door. The navigation stays in front of it all. `public/arrive.js` says where the door stands, `src/door.css` moves it.
- `public/arrive.js` also keeps the page before on the screen until the new one is drawn, for 1.4 seconds at most, and starts a part of the home page, such as `/#start`, in the light of the day.
- From page to page of the docs only the words change. The logo, the navigation and the list of pages stay where they are.
- `node scripts/verify/website.mjs` goes from page to page and fails when one flashes in another color or the navigation cannot be read. `pnpm verify` runs it.
- The same check opens every page in both languages on a phone, 390, 360 and 320 pixels wide. It fails when words lie on each other, stand outside the screen, or a command has to be pushed aside to be read.

## The list of apps

https://tupa.one/apps shows every app and where it runs. Nobody keeps it by hand:

- **Which apps there are** comes from the `tupa` part of each `apps/*/package.json`, with the name, the sentence and `public/icon.svg`. `src/apps/plugin.ts` reads them when the site is built. Each of them has a web app. The window of an app shows what its icon has inside the arch, so the icon keeps the measures of the others and its `clip-path` is called `arch`.
- **Web availability** comes from the deployed Demo Worker through the `DEMO` binding. Its `/web-apps.json` holds the build version and the IDs it serves. Until an ID appears, both its window and table entry have no demo link.
- **The version in the App Store** and what comes next come from [app-status.mjs](../../scripts/ops/app-status.mjs), which the workflow [App status](../../.github/workflows/app-status.yml) runs after every push to `main`. It leaves the result at `dev.tupa.one/data/apps.json`. The Worker of this site writes the result into the page. When a store gives no answer, the last result stays. When nothing is known, the page says so.
- **Planned apps** are in `src/apps/planned.ts`, which only this site reads. One leaves by itself when a folder of its name is in `apps`. The owner decides what is in it.
- **Android** is in the making as soon as an app has a folder `android`. Its version is the newest [release on GitHub](../../docs/operate/release-android.md), and a prerelease shows as a beta. Google Play is not read yet.
- The review of Apple shows with a key that [can only read](../../docs/build/app-store.md#show-the-review-on-the-website).

Run `python3 scripts/font.py` after adding an app, so that the font has the characters of its name and sentence.

## The docs

https://tupa.one/docs explains Tupa to the people who use it. The [guides in this repository](../../docs/README.md) are for those who run or change the code, and the docs link to them.

- Each page is a file in `src/docs/en` and one with the same name and the same parts in `src/docs/zh`. `src/docs/names.ts` sets their order. The build makes `/docs/<name>` of each.
- A page starts with its name, title, lead and description. In the title, `|` starts a new line and `*stars*` mark the main words. Mark at most two phrases in a lead.
- `## Title {#id}` starts a part. Give the id of a part a second thought: people link to it. `>` is something to say to an assistant, and a code block gets a copy button. On a phone a long command goes on in the next line, a little to the right, and breaks only between its words. The other way was to push it aside, but nobody sees that there is more.
- Links: `docs:install#nas` leads to a page, `#nas` to a part of the same page, `page:privacy` and `home:start` to the rest of the website, and `repo:docs/README.md` to a file of this repository. `src/docs/docs.test.ts` checks them all.
- `thing: nas` at the start of a page puts a model of the website beside the title.
- The docs begin with a house that has a room for each group of pages (`src/docs/House.tsx`, drawn by `src/scene/house.ts`). The list beside it says the same in words, because a picture alone hides the choice from people who do not try it. In each room stands what the icon of its row shows, so both can be matched without pointing. A room and its row light up together, and a press on either opens the group. After a change of the house run `node models/render.mjs home` and turn the two pictures into `home.webp` and, at half the size, `home-dark.webp`.
- `Model` in `src/sections/Model.tsx` shows such a thing, here and on the pages beside the docs. It is a picture until someone touches it. Then `src/scene/turntable.ts` is loaded and draws it as a solid: it leans to the mouse, can be dragged all the way around and comes home by itself. A finger that goes up or down still scrolls the page. No sign says that it turns, since the page is complete without it. A picture that starts to turn at once was the other way, but then a page with six of them would never rest.
- Show it before you explain it. A picture is a paragraph by itself, with words for people who can't see it: `![The form for a new trip](shot:trip-new)` is a real screen, `![…](beside:trip-new)` is one at the side of the whole part, and `![…](draw:pair)` is a drawing from `src/docs/drawings.tsx`. A list whose every line starts with a `shot:` stands side by side, and with numbers it shows steps.
- Never take a screen by hand. `scripts/shots.mjs` takes all of them with made-up data, in both languages, light and dark, and says at its top how to run it. Run its group again whenever such a screen changes, look at the result, and commit the files in `src/docs/shots` with the change.
- Write only what already works, and change the page in the same release as the feature.

## What is counted

Cloudflare counts visits with a script that it adds to every page, and [services/counts](../counts/README.md) counts visitors and which buttons people press. Neither uses a cookie or knows who someone is. Links are counted by themselves. For another button that matters, call `count` from `src/count.ts` with a name. The page for import links has neither, because its address holds a trip.

## Put it on tupa.one

It [goes out by itself](../../docs/operate/release.md) after a push to `main`. The Worker is `tupa-site`, in `src/worker.ts`. `node scripts/deploy/site.mjs start` runs it on this computer after a build.

Cloudflare hands out the pages and files without asking the Worker, because each question to it counts against what all sites of the account may use in a day. [headers.ts](src/headers.ts) holds their headers and the few addresses that the Worker answers. A new redirect or a page with changing content needs its address in that list.

The first Trip app still asks tupa.one for photos, flights and weather, and iPhones for the file that lets links open it. `tupa-site` hands `/api`, `/.well-known` and two pictures to the earlier Worker, `tupa-web`, which has no address of its own any more. Only `/.well-known/assetlinks.json`, with which Android opens links, is in `public` here. Do not deploy or delete `tupa-web`: it holds the keys of these services, and its source is kept outside this repository.
