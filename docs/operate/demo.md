# Show a public demo

The demo is every web app, filled with examples, for people who want to look before they install anything. A visitor is signed in from the start and can change everything.

It has no server. There is no API, database, account or key behind it, only the built files. What a visitor changes stays in their own browser, survives a reload and is never sent anywhere. **Start over** in the settings brings the examples back.

```sh
node scripts/demo.mjs start                                         # try it on this computer
TUPA_ORIGIN=https://demo.example.com node scripts/demo.mjs deploy   # the Worker tupa-demo
```

demo.tupa.one [goes out by itself](release.md) after a push to `main`. For a demo of your own, deploying needs `wrangler login` and a domain in the same Cloudflare account. It touches no other installation.

## What a new app needs

Nothing extra. An app that follows the [new app guide](../build/new-app.md) appears here with its own `addSamples`. Examples are planned around today. Until a visitor changes something, they are made again each day and after each release.

`isDemo` from `@tupa/account/demo` tells a screen that it runs here. Use it only to leave out what needs a server.

## What is missing

Whatever needs a server is left out: the assistant, connecting ChatGPT or Claude, pairing a phone and the sign-in settings. Trips that a visitor makes find cities, but no hotels, photos or weather. The photos in the examples load from Unsplash.
