# mcp.tupa.one/my

One address for the servers of everyone. ChatGPT finds a plugin in its directory by a single fixed address, but each person has a Tupa server of their own. The relay asks for the address of that server, sends the person there to sign in and choose what ChatGPT may see, and passes on each request.

Nobody needs it. A server can be [added to ChatGPT or Claude directly](../../docs/memory/connect-ai.md), and then nothing passes through here. A server needs no change and does not know the relay before someone connects.

## Why it works this way

- **Someone wants to** choose Tupa from the list in ChatGPT and have it work with their own server.
- **Ways:** (A) Let ChatGPT ask for the address and connect directly. The best way, but OpenAI offers such plugin templates only to partners. (B) A relay with a list of who has which server. Simple tokens, but a database of everyone's servers and keys is worth stealing. (C) A relay that remembers nothing.
- **Chosen:** C. What it has to know again is sealed and carried by the browser for an hour, and by ChatGPT after that. The cost is that requests and answers pass through it, so the page and the [privacy policy](../site/src/pages/privacy.tsx) say so before anyone connects. If OpenAI opens templates to us, change to A.
- **Asking for the address** can't be avoided, because only the person knows it. The browser fills it in the next time.
- **Ten times more:** nothing grows here. Each message of ChatGPT is one request, and all sites of the account share what a day allows.

## The way of a connection

1. ChatGPT opens `/my/authorize`. The page asks for the address of the server.
2. `/my/start` checks that a Tupa server answers there, introduces itself as ChatGPT and names the page where the server asks its owner. The browser gets a sealed cookie.
3. The owner signs in on their own server and chooses. The server sends them back to `/my/callback` with a code, and from there they return to ChatGPT with a code of the relay.
4. ChatGPT turns it into tokens at `/my/token`. Inside them, sealed, are the address of the server and its own tokens. ChatGPT can't read them.
5. `/my/mcp` opens the seal and passes the request on. When the server is off, ChatGPT gets a sentence that says so, and the connection stays.

Ending it on the server under Connected assistants works at once. It stands there as ChatGPT at `mcp.tupa.one`.

## What it must never do

[relay.test.ts](src/relay.test.ts) runs all of this against a real server.

- **Keep or log anything.** There is no database, and logs are off. Nothing in the code writes one.
- **Send someone's access to a stranger.** Only the address of ChatGPT gets answers. The way back needs the cookie of the browser in which the address was typed, so a link from someone else leads nowhere. The answer has to come from the server that was asked (`iss`).
- **Reach what is not public.** Only HTTPS, only names on the public internet, only the usual ports, and it follows no redirect. An answer that is not from a Tupa server is dropped.
- **Pass on anything but Tupa.** [tools.ts](src/tools.ts) lists the tools. A test fails when the server has one more. A new tool also needs a scan of the plugin at OpenAI.
- **Break the Trip connector.** `mcp.tupa.one/mcp` is an older Worker, `tupa-mcp`, without a sign-in. The relay only has the paths below `/my` and the two descriptions under `/.well-known` that belong to them.

## The page in the directory

[listing](listing) holds the name, the texts and the tests for OpenAI. `node scripts/ops/chatgpt-plugin.mjs` checks and packs it. A new version goes into the same plugin at `platform.openai.com/plugins` and is reviewed before anyone gets it. The first plugin, with the package name `tupa`, belongs to the Trip connector, and its address could not be changed. The reviewer signs in at `review.tupa.one`, whose example trips have to be [renewed first](../../docs/operate/release.md). Their password is typed there and never stands in this repository. The film for the reviewer is `services/site/public/chatgpt-plugin.mp4`, served at `tupa.one/chatgpt-plugin.mp4`. A draft does not open in ChatGPT, so its chat was recorded with the server of the reviewer added as a custom connector.

## Release

It [goes out by itself](../../docs/operate/release.md). The first release makes the key that seals everything, `RELAY_KEY`, and keeps it at Cloudflare only. A new key ends every connection.

To try it here, with a server on `http://localhost:8787`:

```sh
pnpm --filter @tupa/relay build && node scripts/deploy/relay.mjs start
```
