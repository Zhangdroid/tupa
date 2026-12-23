# tupa.one

The website of Tupa: the home page, the [docs](#the-docs), support, the policies and the page that shows import links. React and TypeScript. The home page has the first scene, the server models and the wall of windows drawn in WebGL2.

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

## The navigation

Every page has the same one, `src/sections/Nav.tsx`: Product, Apps, Install, Docs and the mark of GitHub. It only marks where someone is. On a phone it is at the bottom.

- These five places are the most it may have, each one that many people look for.
- A new app goes under Apps, first as a window of the home page and later as a page of its own at `/apps/<name>`. It never gets a place in the navigation.
- The demo has its place on the first screen, next to Install, and in the Apps part. It is not in the navigation.
- News, such as a blog and a list of changes, shares one page and starts in the footer.
- dev.tupa.one, the site for developers, is in the footer, in the overview of the docs and on their page for developers. Details for developers belong there, so the docs keep them short.
- Support and the policies are in the footer only. Their addresses stay, because stores and connector listings point to them.
- The contents of the docs stand at the left of a page, and fold away above the text on a phone.
- Between two pages the navigation stays where it is. `public/arrive.js` keeps the page before on the screen until the new one is drawn, for 1.4 seconds at most. It also starts a part of the home page, such as `/#start`, in the light of the day.
- `node scripts/verify/website.mjs` goes from page to page and fails when one flashes in another color or the navigation cannot be read. `pnpm verify` runs it.

## The docs

https://tupa.one/docs explains Tupa to the people who use it. The [guides in this repository](../../docs/README.md) are for those who run or change the code, and the docs link to them.

- Each page is a file in `src/docs/en` and one with the same name and the same parts in `src/docs/zh`. `src/docs/names.ts` sets their order. The build makes `/docs/<name>` of each.
- A page starts with its name, title, lead and description. In the title, `|` starts a new line and `*stars*` mark the main words. Mark at most two phrases in a lead.
- `## Title {#id}` starts a part. Give the id of a part a second thought: people link to it. `>` is something to say to an assistant, and a code block gets a copy button.
- Links: `docs:install#nas` leads to a page, `#nas` to a part of the same page, `page:privacy` and `home:start` to the rest of the website, and `repo:docs/README.md` to a file of this repository. `src/docs/docs.test.ts` checks them all.
- `thing: nas` at the start of a page puts a model of the website beside the title.
- Show it before you explain it. A picture is a paragraph by itself, with words for people who can't see it: `![The form for a new trip](shot:trip-new)` is a real screen, `![…](beside:trip-new)` is one at the side of the whole part, and `![…](draw:pair)` is a drawing from `src/docs/drawings.tsx`. A list whose every line starts with a `shot:` stands side by side, and with numbers it shows steps.
- Never take a screen by hand. `scripts/shots.mjs` takes all of them with made-up data, in both languages, light and dark, and says at its top how to run it. Run its group again whenever such a screen changes, look at the result, and commit the files in `src/docs/shots` with the change.
- Write only what already works, and change the page in the same release as the feature.

## Put it on tupa.one

The Worker `tupa-web` serves the website. The earlier site, whose source is kept outside this repository, still holds the services of the first Trip app and the files that let links open it, so the new pages are laid over a build of it:

```sh
pnpm --filter @tupa/site build
# In the source of the earlier site, in apps/web:
TUPA_APPLE_TEAM_ID=<team> pnpm build
# Back here:
node scripts/ops/site.mjs <that apps/web>
# In that apps/web again. Note the current version first, so you can go back to it.
wrangler deployments list
wrangler deploy src/site-worker.mjs --keep-vars
```

Afterwards open the home page, `/setup.md`, `/docs`, `/docs/install`, `/docs#claude` (it leads to the Trip connector), `/privacy`, `/terms`, `/support`, an import link and an address that does not exist. To go back, run `wrangler rollback <version>`.
