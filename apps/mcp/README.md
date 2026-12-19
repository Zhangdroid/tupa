# Tupa MCP server

One stateless remote MCP server that lets Claude, ChatGPT and other assistants hand things to Tupa. It has three tools:

- `import_trip`: a new trip. It can be partly planned, with ideas that have no day yet (whale watching, the zoo), plans marked `maybe`, or no dates at all.
- `add_to_trip`: bookings, plans or ideas for a trip the user already has. Items with a date go on that day; items without one become ideas.
- `add_expenses`: expenses, for example receipts the user photographs. The assistant reads the receipt; the tool takes structured data.

Each tool validates its input with the schemas in `@tupa/core` and returns:

- a text summary with an import link, for the model to show the user;
- `structuredContent` with the summary only;
- the link again in `_meta["one.tupa/link"]`, for the card;
- an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) card with an "Open in Tupa" button.

The app name and every domain come from `TUPA_*` settings, so anyone can run their own; see [docs/self-hosting.md](../../docs/self-hosting.md). The values here are the defaults.

The server has no authentication, no storage and no logs of tool input. It runs as a Cloudflare Worker and serves Streamable HTTP at `/mcp`, for protocol revisions 2025-11-25 and 2026-07-28.

## Run locally

```sh
pnpm install
pnpm --filter @tupa/mcp dev     # wrangler dev on http://127.0.0.1:8787
pnpm --filter @tupa/mcp smoke   # in another terminal: list tools, call two, read the card
```

`smoke` takes another endpoint as an argument, such as `pnpm --filter @tupa/mcp smoke https://example.com/mcp`. `pnpm test` also runs the tool handlers directly, and the Worker through the official MCP client under both protocol revisions.

## Link format

```
https://tupa.one/i#3.<data>
```

- `3` is the format version. `<data>` is the JSON of the payload, UTF-8 encoded, compressed with raw DEFLATE (RFC 1951) and written as unpadded base64url.
- The payload is one of:
  - `{ "type": "trip", "trip": Trip }`
  - `{ "type": "add", "items": Item[], "trip"?: TripHint }`
  - `{ "type": "expenses", "expenses": Expense[], "trip"?: TripHint }`

  The schemas are in `packages/core/src/itinerary.ts` and `packages/core/src/expense.ts`.

- The payload is in the fragment, so it never reaches a server.
- The schemas are strict, so any change to the payload bumps the version. `decodeTripLink` reads every older version by upgrading it; version 1 `bookings` become `add`, and version 2 reads as it is. An app that sees a newer version asks the user to update.
- Decoding validates again, and refuses links over 200,000 characters and payloads that inflate to more than 1 MB. The tools refuse input whose link would exceed either limit.
- A five-day trip with 17 items makes a link of about 2.3 KB. Links over 6 KB are flagged as long, because some apps cut long links off when they are shared as text.

## Claude and ChatGPT

Both hosts use the same tools and the same card. The differences are handled in `src/server.ts` and `src/card/card.ts`:

|                      | Claude                                                                                                                         | ChatGPT                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Card format          | MCP Apps (`_meta.ui.resourceUri`, `text/html;profile=mcp-app`)                                                                 | The same; `openai/outputTemplate` is set as an alias                                                                       |
| Card domain          | Derived by Claude; any other `ui.domain` is an error, so it is not set                                                         | `openai/widgetDomain: https://tupa.one`, required to publish                                                               |
| Opening the link     | `ui/open-link`; Claude asks the user first unless the connector is in the directory with `https://tupa.one` as an allowed link | `ui/open-link` if offered, else `window.openai.openExternal`; `openai/widgetCSP.redirect_domains` lists `https://tupa.one` |
| Copy button          | Works where the clipboard is allowed                                                                                           | Clipboard is blocked; the card shows the link to select instead                                                            |
| What the model sees  | Text and `structuredContent`                                                                                                   | The same, so the link is only in the text, not repeated in `structuredContent`                                             |
| Status while running | Not used                                                                                                                       | `openai/toolInvocation/invoking` and `invoked`                                                                             |

If the user dismisses the open-link prompt, the card shows the link instead of opening it some other way. Hosts cache the card, so a change an old copy cannot handle needs a new `CARD_URI`.

Untested: the card and link handling in ChatGPT, and whether `https://tupa.one/i` links open the app, which needs a build of the app with universal links.

## Other assistants

Checked against official docs on 2026-12-18. Each one takes the same URL with no sign-in, so the server needs no changes. Where there is no card, the model reads the link from the text result and shows it to the user.

| Assistant                         | Custom server today                                                                 | Card           | Notes                                                                                                                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini app (web, Android, iOS)    | Settings → Connected Apps → Custom apps → Add a custom app; then `@` it in a chat   | Not documented | US, 18+, personal accounts, English only. Untested with a server without sign-in. Publishing is a preview (Google Connected Console) that reads only up to protocol 2025-11-25 and ignores `structuredContent`. |
| Antigravity (replaces Gemini CLI) | `agy mcp add -t http tupa https://mcp.tupa.one/mcp`                                 | App only       | The CLI and IDE show text. A plugin (`plugin.json` and `mcp_config.json` at a repo root) could follow once the repo is public.                                                                                  |
| Gemini CLI, Gems                  | No                                                                                  |                | Gemini CLI is retired for consumer plans; Gems were replaced by skills.                                                                                                                                         |
| Grok Bot (xAI)                    | Desktop app → Connect apps → Add a custom connector → Remote HTTPS                  | Yes            | Needs X Premium or above. Renders MCP Apps and the `window.openai` calls.                                                                                                                                       |
| Grok app (grok.com)               | grok.com/connectors → New Connector → Custom                                        | Not documented | All plans. Business accounts need an admin.                                                                                                                                                                     |
| Meta Muse                         | Not confirmed: its help pages mention custom connectors but not MCP or a server URL | Not documented | Its directory asks for sign-in credentials and may reject a tool that only returns links.                                                                                                                       |

Business plans of Gemini and Grok let an admin add the server; users cannot.

## What you need to do, in order

Done: the server is live at `https://mcp.tupa.one/mcp`, the website at `https://tupa.one` (with `/i`, `/privacy`, `/terms`, `/support` and `/docs`), it works as a custom connector in Claude, and the OpenAI developer identity is verified as Zhuo Zhang. What is left needs the owner's own accounts. The copy for every directory field, the icons, the ChatGPT package and the screenshot plan are in [`listing/`](listing/); start with [`listing/listing.md`](listing/listing.md).

1. **Try it in ChatGPT** (web only). Go to chatgpt.com/plugins → + → Add custom MCP server. Enter the URL, choose No authentication, accept the warning, choose Create as a plugin, and install it. Then `@`-mention it in a chat. Run the five positive test cases in `listing/openai/plugin.json`, and check the card, the Open in Tupa prompt and the link on web, desktop and phone. ChatGPT requires the plugin to work on mobile.
2. **Take the Claude screenshots** as [`listing/screenshots.md`](listing/screenshots.md) describes: five PNGs, at least 1000 px wide, cropped to the response.
3. **Publish to Claude's directory** at claude.ai/directory/manage → Submit new → MCP connector, from a paid plan. Paste the fields from `listing/listing.md`, upload `listing/icon-512.png` and the screenshots, and add `https://tupa.one` as an allowed link URI, so the card opens Tupa without a prompt.
4. **Publish to ChatGPT's directory.**
   - Build the package: `pnpm --filter @tupa/mcp listing:chatgpt`. It checks OpenAI's limits and writes `listing/dist/tupa-chatgpt-plugin.zip`.
   - At platform.openai.com/plugins, in a project without EU data residency, choose Upload new or existing plugin, pick the verified identity and upload the ZIP.
   - Verify the domain: set the token OpenAI shows as `TUPA_OPENAI_APPS_CHALLENGE` on this Worker and deploy, so it is served at `https://mcp.tupa.one/.well-known/openai-apps-challenge`.
   - Record a video walkthrough of the test cases and add its URL under Review details. Then submit, and publish after approval.
5. **Publish to Gemini** (Google Connected Console, limited preview). Request access at connected.google.com/console/help/?apply. Once in, create the app with the fields in `listing/listing.md`, then verify the domain: set the token from Google's `google-connected-apps.json` as `TUPA_GOOGLE_CONNECTED_APPS_TOKENS` on this Worker and deploy, so it is served at `https://mcp.tupa.one/.well-known/google-connected-apps`. Add testers, then send it for review.
6. **Optionally, try the others** in the table under Other assistants, starting with Grok Bot (it shows the card).

To deploy, run `pnpm --filter @tupa/mcp exec wrangler deploy --var NAME:value` for each verification token (or keep them in `vars` in `wrangler.jsonc`; neither is secret). A deploy without `--var` drops a variable that was set only that way. Keep Bot Fight Mode off for `mcp.tupa.one`, or allow Anthropic's, OpenAI's and Google's IP ranges.
