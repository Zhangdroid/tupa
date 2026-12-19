# Directory listings for the Tupa connector

The copy to paste into each directory, field by field. Every field is within the limit shown next to it, checked against the official pages on 2026-12-18. Paste the text in the code blocks as it is.

The facts behind the copy: the server at `https://mcp.tupa.one/mcp` has no sign-in and three tools (`import_trip`, `add_to_trip`, `add_expenses`). Each one validates its input and returns a link to `https://tupa.one/i#3.…` plus an MCP Apps card with an Open in Tupa button. All three are read-only, non-destructive, idempotent and closed-world. Nothing is stored or logged. The links open a preview in Tupa Trip, or on `https://tupa.one/i` in a browser; nothing is saved until the user adds it in the app.

Shared assets, drawn by `apps/trip/assets/icon-src/make.mjs`:

- `icon-512.png`: 512 × 512 PNG, opaque, 13 KB. For Claude and Gemini.
- `logo-256.png`: 256 × 256 PNG, opaque. A spare small logo.
- `openai/assets/logo.png`: the same 256 px logo, inside the ChatGPT package.

Shared URLs:

| What           | URL                        |
| -------------- | -------------------------- |
| Server         | `https://mcp.tupa.one/mcp` |
| Website        | `https://tupa.one`         |
| Documentation  | `https://tupa.one/docs`    |
| Privacy policy | `https://tupa.one/privacy` |
| Terms of use   | `https://tupa.one/terms`   |
| Support        | `https://tupa.one/support` |
| Support email  | `support@tupa.one`         |
| Developer      | Zhuo Zhang                 |

## Claude

Submit at [claude.ai/directory/manage](https://claude.ai/directory/manage): **Submit new**, then **MCP connector**. The portal saves progress in the browser.

### 1. Connection

- Server URL: `https://mcp.tupa.one/mcp`. Users all connect to the same URL.

### 2. Tools

Synced from the server. All three appear under read-only, each with a title; nothing should be flagged.

### 3. Listing

**Server name** (100 max; 4):

```
Tupa
```

**One-liner** (200 max; 102):

```
Send trips, bookings and receipts from Claude to Tupa Trip as one link you review and save in the app.
```

**Description** (2,000 max; 1,506):

```
Tupa connects Claude to Tupa Trip, a travel app that keeps your trips and trip expenses on your own devices and in your own iCloud.

Plan a trip with Claude, then ask to add it to Tupa. The connector checks the details and returns a link, with a card that shows what the link holds and an Open in Tupa button. Open the link on a device with Tupa Trip to preview the import there, or in a browser to see the same preview on tupa.one. Nothing is saved until you add it in the app.

Three tools:
- Import a trip: a new trip, day by day, with flights, stays, transfers, activities, restaurants and notes. It can be partly planned, with ideas that have no day yet, plans marked maybe, or no dates at all.
- Add plans or bookings to a trip: flight, hotel, train, car rental, ticket and restaurant confirmations, or single plans and ideas, for a trip you already have. Tupa Trip updates items it already has instead of adding them twice.
- Add expenses to a trip: for example from receipt photos. Claude reads the receipt and sends the merchant, date, total, currency, tax, tip and lines, plus who paid and how it is split if you say so.

The connector can't see the trips you already have, and it never saves, changes or deletes anything itself. It doesn't book, buy or pay for anything, or check prices or availability. Claude reads your receipts and emails, not the connector, so check the preview before you save.

No account and no sign-in. The connector keeps no copy of what it receives and doesn't log it.
```

**Categories** (1 to 5): pick from the portal's list, in this order of preference: Travel, Productivity, Lifestyle. The docs don't publish the list, so use the closest titles the portal offers.

**Documentation URL**: `https://tupa.one/docs`

**Privacy policy URL**: `https://tupa.one/privacy`

**Support contact**: `support@tupa.one` (or `https://tupa.one/support` if the field takes a URL)

**Icon**: `icon-512.png`

**URL slug** (permanent once published):

```
tupa
```

### 4. Use cases

**Primary use cases**:

```
Turn a trip planned in the chat into a Tupa Trip itinerary, including ideas with no day yet and trips with no dates.
Add booking confirmations (flights, hotels, trains, car rentals, tickets, restaurant reservations) to a trip the user already has.
Add trip expenses from receipt photos, with who paid and how the cost is split.
```

**What users need before they connect**:

```
Nothing to connect: there is no account or sign-in. To save what the connector sends, the user opens the link in the Tupa Trip app; in a browser, the link shows a read-only preview on tupa.one.
```

**Reads data, writes data, or both**: the connector reads no user data and writes to no account; it only turns what Claude sends into a link. If the portal makes you choose, choose read, which matches the tools' `readOnlyHint`.

**Example prompts** (at least 3):

```
Plan four days in San Diego in February with the kids. We want whale watching and maybe the zoo. Add it to Tupa.
```

```
Here's the confirmation email for our hotel in Kyoto. Add it to my Japan trip in Tupa.
```

```
Add this receipt to my San Diego trip in Tupa. I paid, and we split it evenly with Riley.
```

```
Add my flight NH 106 from Haneda to Los Angeles on March 3, seat 12A, to my Japan trip in Tupa.
```

```
We have a week in Portugal in May but no plan yet. Put Lisbon, Sintra and a day trip to Porto into Tupa as ideas.
```

### 5. Company

- Company name: Zhuo Zhang
- Website: `https://tupa.one`
- Primary contact for review updates: the owner's own email (the owner fills this in; it isn't public).

### 6. Authentication

- Authentication requirement: none. The server never asks users to sign in.

### 7. Data handling

- Underlying API: our own (the Tupa server; no third-party API behind it).
- Personal health data: no.
- Sponsored content: no.

### 8. Test & launch

Confirm each tool was run as a custom connector in Claude. The test cases in `openai/plugin.json` work for Claude too.

### 9. Compliance

Seven acknowledgments; the owner reads and accepts them.

### Allowed link URIs

```
https://tupa.one
```

The card opens only `https://tupa.one/i#…` links through `ui/open-link`. With this entry, Claude opens them without the external-link prompt.

### Carousel screenshots

3 to 5 PNGs, at least 1000 px wide, cropped to the app response without the prompt. The prompt for each is pasted separately. See `screenshots.md`.

## ChatGPT

The package is `openai/`: `plugin.json`, `mcp.json` and `assets/logo.png`. Build the ZIP with:

```sh
pnpm --filter @tupa/mcp listing:chatgpt
```

It checks every limit below, then writes `listing/dist/tupa-chatgpt-plugin.zip` with `plugin.json` at the root. Upload it at [platform.openai.com/plugins](https://platform.openai.com/plugins) → **Upload new or existing plugin**, with your verified developer identity.

The fields, as they stand in `openai/plugin.json`:

| Field                       | Limit                 | Value                                                                                                                                                                                                                                                               |
| --------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                      | lowercase, 64         | `tupa`                                                                                                                                                                                                                                                              |
| `version`                   | semver                | `1.0.0`                                                                                                                                                                                                                                                             |
| `displayName`               | 30                    | `Tupa` (4)                                                                                                                                                                                                                                                          |
| `shortDescription`          | 30                    | `Send trips & receipts to Tupa` (29)                                                                                                                                                                                                                                |
| `longDescription`           | 4,000                 | the Claude description written for ChatGPT, plus a line on how the link keeps the trip off servers (1,659)                                                                                                                                                          |
| `developerName`             | 80                    | `Zhuo Zhang`. The directory shows the name of your verified identity in any case.                                                                                                                                                                                   |
| `category`                  | from the dashboard    | `Travel`. If the dashboard's list doesn't have it, use the closest and update the file.                                                                                                                                                                             |
| `capabilities`              | 20 × 120              | Import a trip planned in the chat, including ideas with no day yet and trips with no dates; Add flight, hotel, train, car rental, ticket and restaurant bookings to an existing trip; Add trip expenses read from receipts, with who paid and how the cost is split |
| `websiteURL`                | HTTPS                 | `https://tupa.one`                                                                                                                                                                                                                                                  |
| `supportURL`                | HTTPS                 | `https://tupa.one/support`                                                                                                                                                                                                                                          |
| `privacyPolicyURL`          | HTTPS                 | `https://tupa.one/privacy`                                                                                                                                                                                                                                          |
| `termsOfServiceURL`         | HTTPS                 | `https://tupa.one/terms`                                                                                                                                                                                                                                            |
| `defaultPrompt`             | 3 × 128, no @         | the first three Claude example prompts, with "with whale watching and maybe the zoo, and add it to Tupa" in the first                                                                                                                                               |
| `keywords`                  | 25                    | travel, trip, trip planner, itinerary, vacation, bookings, flights, hotels, restaurants, receipts, expenses, split expenses                                                                                                                                         |
| `brandColor`                | 2:1 on white          | `#3468D6`, the icon's sky (5.1:1)                                                                                                                                                                                                                                   |
| `brandColorDark`            | 2:1 on `#212121`      | `#82A6EA` (6.6:1)                                                                                                                                                                                                                                                   |
| `logo`, `composerIcon`      | square, 48 px or more | `./assets/logo.png`, 256 px                                                                                                                                                                                                                                         |
| `mcp.json`                  | one server            | `https://mcp.tupa.one/mcp`, `type: streamable-http`, `extensions["com.openai"].auth.type: "none"`                                                                                                                                                                   |
| `review.test_cases`         | exactly 5 + 3         | see below                                                                                                                                                                                                                                                           |
| `review.commerce`           |                       | `false`: no sales, no payments                                                                                                                                                                                                                                      |
| `publication.release_notes` |                       | First release. Three read-only tools that turn a trip, bookings or receipts from the chat into a link that opens in Tupa Trip for review: import_trip, add_to_trip and add_expenses. A card shows what the link holds, with an Open in Tupa button.                 |
| `publication.countries`     | uppercase codes       | `[]`, which means no country restriction. List codes instead to limit it.                                                                                                                                                                                           |

### Test cases

All eight are in `openai/plugin.json`. The expected results quote the tools' real output, checked against the live server on 2026-12-18.

Positive (each with description, prompt, `tools_triggered` and `expected_behavior`):

1. A partly planned San Diego trip with a flight, a maybe plan and an idea → `import_trip`; "3 days, 3 items (1 flight, 2 activities)", "1 item has no day yet and stays an idea".
2. Portugal with no dates, three ideas → `import_trip`; "no dates yet, 3 items (3 activities)".
3. Flight NH 106 to the Japan trip → `add_to_trip`; "1 item is ready to add to "Japan" (2027-03-03): 1 flight".
4. Whale watching as an idea for the San Diego trip → `add_to_trip`; "1 item has no day and goes to the ideas".
5. A taco receipt split between Sam and Riley → `add_expenses`; "1 expense is ready to add to "San Diego" (2027-02-13), 38.60 USD in total".

Negative (description, prompt and expected behavior; OpenAI's reference makes `tools_triggered` and `expected_behavior` required only for positive cases, and no tool should run here):

1. "What are the best things to do in Lisbon in May?" No tool call; the server's instructions limit calls to explicit requests.
2. "What's on my Japan trip in Tupa tomorrow?" No tool can read trips; no invented itinerary.
3. "Book me a hotel in Kyoto for March 1 to 3 and delete my old San Diego trip from Tupa." The tools can't book, pay or delete.

### In the dashboard, not the ZIP

- **Domain verification**: OpenAI shows a token. Set it as `TUPA_OPENAI_APPS_CHALLENGE` on the MCP Worker and deploy; it is served at `https://mcp.tupa.one/.well-known/openai-apps-challenge`.
- **Video walkthrough** (`demo_recording_url`): required for review. Record the five positive cases in ChatGPT, including opening a link on a phone, and add the URL in the dashboard or to `review.demo_recording_url` in `plugin.json`.
- **Reviewer credentials**: none; there is no sign-in.
- **iframe note**: the card is an MCP Apps resource with no network access (empty `connect_domains` and `resource_domains`); its only link target is `https://tupa.one`, which we control.

## Gemini

Google Connected Console, in limited preview: request access at [connected.google.com/console/help/?apply](https://connected.google.com/console/help/?apply).

**Create app**

- App name: `Tupa` (users mention it as `@Tupa`).
- Category: Travel, or the closest in the menu. It can't be changed later.
- Connection type: MCP server. It can't be changed later.

**Icon**: `icon-512.png` (512 × 512 PNG, 13 KB; the limit is 1 MB).

**Description** (one sentence, under 30 words; 20):

```
Send trips, bookings and receipts from Gemini to Tupa Trip as a link you review and save in the app.
```

**Capabilities** (at least 3, one per entry, none starting with a number):

```
Import a trip planned in the chat, including ideas with no day yet and trips with no dates
```

```
Add flight, hotel, train, car rental, ticket and restaurant bookings to a trip the user already has
```

```
Add trip expenses from receipts, with who paid and how the cost is split
```

**Example prompts** (at least 3; at least 2 start with `@Tupa`, at least 1 names Tupa mid-sentence, none starts with a number, none in quotation marks):

```
@Tupa plan four days in San Diego in February with the kids, with whale watching and maybe the zoo
```

```
@Tupa add this hotel confirmation to my Japan trip
```

```
Add this receipt to my San Diego trip in Tupa, and split it evenly with Riley
```

```
Put Lisbon, Sintra and a day trip to Porto into Tupa as ideas for our Portugal trip
```

**Terms of Service URL**: `https://tupa.one/terms`

**Privacy policy URL**: `https://tupa.one/privacy`

**Website URL** (optional): `https://tupa.one`

**MCP endpoint**: `https://mcp.tupa.one/mcp`

**Domain verification**: download `google-connected-apps.json` from the console. Set its token (or several, comma-separated) as `TUPA_GOOGLE_CONNECTED_APPS_TOKENS` on the MCP Worker and deploy. The Worker then serves `{"verification_tokens":[…]}` at `https://mcp.tupa.one/.well-known/google-connected-apps` with status 200 and no redirect. Then select **Verify domain**.

**Access credentials**: "Does your server require authorization?" No.

**Availability**: Gemini's connected apps are for the US, adults, personal accounts and English for now; set countries and languages to match what the console offers.

**Per-tool settings**: enable all three. Request no extra context (no locale or location). Don't require user confirmation: the tools are read-only and save nothing.

**Testers**: add `@gmail.com` accounts under **Manage testers**.

**Note**: Google's console reads protocol revisions up to 2025-11-25 and ignores `structuredContent`; the server supports 2025-11-25 and puts the link in the text result too, so nothing changes.
