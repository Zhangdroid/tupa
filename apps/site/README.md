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
