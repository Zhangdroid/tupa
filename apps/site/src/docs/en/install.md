---
name: Install Tupa
title: Move in | *in a few minutes*
lead: Let *your AI* do it, or follow the steps yourself. Every way runs *the same Tupa*.
about: On your computer, a NAS or Cloudflare
---

## Choose a place {#where}

![Tupa can live on your computer, on a NAS at home or on Cloudflare](draw:places)

You can move later. All three run the same Tupa. To look around first, [try the demo](https://demo.tupa.one).

## Let your AI install it {#ai}

Give this to an AI that can use your computer, such as Claude Code or Codex:

```text
Set up Tupa for me. Follow https://tupa.one/setup.md
```

It goes about like this:

![A talk in which the assistant asks where Tupa should live, shows a plan, waits for a yes and hands over a link](draw:talk)

Keep passwords and keys out of the chat.

## Create the first account {#account}

![The first page of a new server asks for a name and an email address](beside:setup)

Open the link and [create your account](docs:first-steps). Whoever opens it first owns the server, so send it to nobody. It works for ten minutes.

You installed Tupa by hand? Then ask for the link in a second terminal, in the same folder:

```sh
node scripts/setup.mjs --link
```

Add `--nas` for Docker or `--worker` for Cloudflare. A NAS without a screen has [its own guide](repo:docs/operate/setup.md#nas-or-docker).

## On your computer {#computer}

You need Git, [Node.js](https://nodejs.org) 24.11 or newer, and pnpm 12.30.1. This works on Mac and Linux.

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

Leave the terminal open and open `http://localhost:8787`.

- **Stop it** with Ctrl+C. The last command starts it again.
- **Your data** is in the folder `.tupa-cloud`.

## On a NAS or home server {#nas}

You need Docker with Compose. In the folder of Tupa, run:

```sh
docker compose up -d --build --wait
```

- **Stop it** with `docker compose down`. Never add `-v`, because that erases your data.
- **After a restart** of the machine it starts by itself.
- **Your data** is in the Docker volume `cloud-data`.

## On Cloudflare {#cloudflare}

You need a Cloudflare account with a workers.dev subdomain and R2 turned on, and the same tools as [on your computer](#computer). Cloudflare may charge you for what you use beyond its free limits.

Put your own subdomain into the last two lines, and a name that you don’t use yet. The first of them only shows the plan, and the second carries it out.

```sh
pnpm install --frozen-lockfile
pnpm exec wrangler login
node scripts/start.mjs cloudflare --worker tupa.YOURS.workers.dev --plan
TUPA_CONNECT_PAGE=https://tupa.YOURS.workers.dev/connect node scripts/start.mjs cloudflare --worker tupa.YOURS.workers.dev --apply
```

The setting at the front lets you connect Claude or ChatGPT later. Nothing is connected until you allow it.

Afterwards, keep a private copy of `server/.wrangler/install-secrets.json`. Without it, nobody can sign in with a password after a move or a repair.

## Reach it from outside {#outside}

A server at home listens only to its own machine. To use it on your phone or with Claude and ChatGPT, it needs an HTTPS address.

![A phone reaches a server at home through Tailscale. Claude and ChatGPT need a public address, such as one from Cloudflare](draw:outside)

- **For your own devices**, [Tailscale](https://tailscale.com) gives the server a private HTTPS address. The [guide for a NAS](repo:docs/operate/cloud-nas.md) has the commands.
- **For the Claude and ChatGPT apps**, the address must be public, because they connect from their own servers. Cloudflare is the simplest way.
- **Don’t open a port** on your router.

Put the new address into the file `.env` on your server, as `TUPA_ORIGIN=https://…`, and restart Tupa. On a computer, start it with `pnpm cloud:dev` from then on.

Choose the address before you make a passkey. A passkey works only at the address where it was made.

## Extras for Trip {#extras}

Cities, weather, exchange rates and pictures of sights work without a key. Three more are optional, and need a key:

| What                                                          | Setting                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------- |
| Real photos behind a trip, from Unsplash                      | `TUPA_UNSPLASH_KEY`                                                   |
| Hotels and addresses while typing on the web, from Apple Maps | `TUPA_APPLE_TEAM_ID`, `TUPA_APPLE_MAPS_KEY_ID`, `TUPA_APPLE_MAPS_KEY` |
| Times and airports by flight number, from AeroDataBox         | `TUPA_AERODATABOX_KEY`                                                |

On a computer or NAS, put them into the file `.env` and restart Tupa. For Cloudflare, run `pnpm exec wrangler secret put NAME --config server/wrangler.generated.json` for each one. The file `.env.example` lists every setting, and says how to turn a service off.
