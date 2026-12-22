# tupa.one

The home page of Tupa. React and TypeScript, with the first scene, the server models and the wall of windows drawn in WebGL2.

```sh
pnpm install
pnpm --filter @tupa/site dev
pnpm --filter @tupa/site build   # writes dist/, which runs at any address
```

- `src/content.ts` holds all text. English is the default and Chinese is a translation. The words inside the drawn cards are in `src/scene/atlas.ts`.
- After changing any text, run `python3 scripts/font.py` so the small font files keep every character.
- `src/scene` draws, and `src/sections` holds the page. Every scene lowers its detail on slow devices and stands still with `prefers-reduced-motion`.
- The names in the wall of windows are ideas, except Trip. Do not show an app as finished before it is.

## Put it on tupa.one

The Worker `tupa-web` serves the website. The earlier site on the `archive` branch still holds the connector guide, the policies, the import links and the services of the first Trip app, so the new home page is laid over a build of it:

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

Afterwards open the home page, `/docs`, `/privacy`, `/terms`, `/support` and `/i`. To go back, run `wrangler rollback <version>`.
