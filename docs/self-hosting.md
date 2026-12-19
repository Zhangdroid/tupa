# Self-hosting

You can run your own Tupa by changing configuration only. Every value that differs between deployments is a `TUPA_*` variable, read by `readConfig` in `packages/core/src/config.ts`. Unset variables keep the defaults below.

| Variable                            | Default                     | What it is                                                                                                         |
| ----------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `TUPA_APP_NAME`                     | `Tupa`                      | Name in the assistant card and tool text, 32 characters at most                                                    |
| `TUPA_LINK_ORIGIN`                  | `https://tupa.one`          | Domain of import links and universal links                                                                         |
| `TUPA_LINK_PATH`                    | `/i`                        | Path of import links on that domain                                                                                |
| `TUPA_MCP_ORIGIN`                   | `https://mcp.tupa.one`      | Public origin of the MCP Worker                                                                                    |
| `TUPA_BUNDLE_ID_PREFIX`             | `one.tupa`                  | Bundle ID prefix; the Trip app is `<prefix>.trip`                                                                  |
| `TUPA_ICLOUD_CONTAINER`             | `iCloud.<prefix>`           | CloudKit container                                                                                                 |
| `TUPA_APPLE_TEAM_ID`                | see below                   | Your Apple Developer Team ID; turns on universal links and signs the app                                           |
| `TUPA_OPENAI_APPS_CHALLENGE`        | unset                       | Domain verification token from OpenAI, only to publish in ChatGPT (Worker only)                                    |
| `TUPA_GOOGLE_CONNECTED_APPS_TOKENS` | unset                       | Domain verification tokens from Google Connected Console, comma-separated, only to publish in Gemini (Worker only) |
| `TUPA_SCHEME`                       | `tupa`                      | The app's URL scheme, for `tupa://i#…` (app and website)                                                           |
| `TUPA_SUPPORT_EMAIL`                | `support@tupa.one`          | Contact address on the website (website only)                                                                      |
| `TUPA_APP_STORE_URL`                | unset                       | The app's App Store page; until set, the website says it's coming soon                                             |
| `TUPA_PHOTOS_ORIGIN`                | `<link origin>/api/photos`  | Cover photo proxy (holds the Unsplash key); empty turns photo search off                                           |
| `TUPA_FLIGHTS_ORIGIN`               | `<link origin>/api/flights` | Flight lookup by number (holds the schedule source's key); empty turns it off                                      |
| `TUPA_WEATHER_ORIGIN`               | `<link origin>/api/weather` | Weather at a destination (holds the WeatherKit key); empty leaves weather out                                      |

`TUPA_APPLE_TEAM_ID` defaults to Tupa's own Team ID, `RD548YMR7R`, only while `TUPA_BUNDLE_ID_PREFIX` is Tupa's `one.tupa`. A Team ID is public (it appears in every apple-app-site-association file) and only means something with the bundle IDs it signs, so with any other prefix it is unset until you set your own.

A malformed value stops the Worker with an error that names the variable.

## The MCP Worker

The Worker in `apps/mcp` needs no Cloudflare account to run locally:

```sh
pnpm install
cp apps/mcp/.dev.vars.example apps/mcp/.dev.vars   # optional: edit your values
pnpm --filter @tupa/mcp dev                        # http://127.0.0.1:8787/mcp
pnpm --filter @tupa/mcp smoke
```

To deploy it to your own Cloudflare account (the Workers Free plan is enough), put your domain on Cloudflare, then:

```sh
cd apps/mcp
npx wrangler login
npx wrangler deploy --name my-trips-mcp --domain mcp.example.org \
  --var TUPA_APP_NAME:"My Trips" \
  --var TUPA_LINK_ORIGIN:https://example.org \
  --var TUPA_MCP_ORIGIN:https://mcp.example.org \
  --var TUPA_BUNDLE_ID_PREFIX:org.example \
  --var TUPA_APPLE_TEAM_ID:ABCDE12345
```

`wrangler.jsonc` holds only the defaults: no account, zone or route is committed. Add the server to an assistant as `https://mcp.example.org/mcp`; see `apps/mcp/README.md`.

## The website

`apps/web` is the site on the link domain: the page at `/i` that previews an import link in the browser and hands it to the app, a landing page, the privacy policy, terms, support and connector docs, and the files under `/.well-known` that make links open the app. It is a static site built by Astro (pages in `apps/web/src/pages`), with a script for `/i` and the [Liquid Glass](https://github.com/bilalgursen/liquid-glass) components (MIT, copied into `apps/web/src/components/liquid-glass`), served by a small Worker (Workers Free plan) that redirects `www` to the apex and adds security headers.

The build reads the same `TUPA_*` variables, so build with yours:

```sh
TUPA_APP_NAME="My Trips" \
TUPA_LINK_ORIGIN=https://example.org \
TUPA_MCP_ORIGIN=https://mcp.example.org \
TUPA_BUNDLE_ID_PREFIX=org.example \
TUPA_APPLE_TEAM_ID=ABCDE12345 \
TUPA_SUPPORT_EMAIL=help@example.org \
pnpm --filter @tupa/web build      # writes apps/web/dist
pnpm --filter @tupa/web preview    # wrangler dev on http://localhost:8787
```

Before you deploy:

- The privacy policy and terms (`apps/web/src/pages/privacy.astro` and `terms.astro`) describe Tupa's own deployment. Rewrite them for yours, and fill in `OPERATOR` and `GOVERNING_LAW` in `apps/web/src/site.ts`; the build warns while they are placeholders.
- Replace the two routes in `apps/web/wrangler.jsonc` (`tupa.one` and `www.tupa.one`) with your domain and its `www`.

Then deploy with `pnpm --filter @tupa/web exec wrangler deploy` after `wrangler login`.

## Universal links

Import links (`https://example.org/i#3.…`) open the app through universal links. That needs `https://example.org/.well-known/apple-app-site-association`, served as `application/json` over HTTPS with no redirect. With `TUPA_APPLE_TEAM_ID` set, both the website and the MCP Worker serve it:

- deploy the website on your link domain (above), which is the simplest; or
- route that path on your link domain to the MCP Worker: in the Cloudflare dashboard, open Workers & Pages → your Worker → Settings → Domains & Routes → Add → Route, with `example.org/.well-known/*`; or
- serve the same JSON from your own web server.

The website also serves `/.well-known/assetlinks.json` for Android App Links. Its list of certificate fingerprints is empty until there is an Android build; see `apps/web/src/well-known.ts`.

The MCP Worker serves the OpenAI verification token at `/.well-known/openai-apps-challenge` on its own host, when `TUPA_OPENAI_APPS_CHALLENGE` is set.

It also serves `{"verification_tokens": [...]}` at `/.well-known/google-connected-apps` on its own host, with status 200 and no redirect, when `TUPA_GOOGLE_CONNECTED_APPS_TOKENS` is set. Copy each token from the `google-connected-apps.json` file that Google Connected Console offers; separate several with commas. Unset, both paths return 404.

Set either one when you deploy, for example `wrangler deploy --var TUPA_GOOGLE_CONNECTED_APPS_TOKENS:<token>`, or add it to `vars` in your own copy of `wrangler.jsonc`. Neither is a secret: both are served publicly.

## The iOS app

Open Tupa.xcodeproj and set your signing team and bundle identifier. The native preview uses the weather endpoint in Info.plist and the flight lookup in Trip/Capture.swift. File sharing is independent of web links. Universal link import and CloudKit sharing are pending.
