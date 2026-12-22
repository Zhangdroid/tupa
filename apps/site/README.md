# tupa.one

The website of Tupa: the home page, the guide of the Trip connector, support, the policies and the page that shows import links. React and TypeScript. The home page has the first scene, the server models and the wall of windows drawn in WebGL2.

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

## Put it on tupa.one

The Worker `tupa-web` serves the website. The earlier site on the `archive` branch still holds the services of the first Trip app and the files that let links open it, so the new pages are laid over a build of it:

```sh
pnpm --filter @tupa/site build
# In a checkout of `archive`, in apps/web:
TUPA_APPLE_TEAM_ID=<team> pnpm build
# Back here:
node scripts/ops/site.mjs <that apps/web>
# In that apps/web again. Note the current version first, so you can go back to it.
wrangler deployments list
wrangler deploy src/site-worker.mjs --keep-vars
```

Afterwards open the home page, `/setup.md`, `/docs`, `/privacy`, `/terms`, `/support`, an import link and an address that does not exist. To go back, run `wrangler rollback <version>`.
