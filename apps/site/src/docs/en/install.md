---
name: Install Tupa
title: Move in | *in a few minutes*
lead: Let *your AI* do it, or follow the steps yourself. Every way runs *the same Tupa*.
about: On your computer, a NAS or Cloudflare
---

## Choose a place {#where}

| Place                | Good for                                                          | Who can reach it                                       |
| -------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
| Your computer        | A first look, or a Mac mini that stays on                         | Only that computer, until you set up more              |
| A NAS or home server | A home for good, on a box you own                                 | Only that box, until you set up more                   |
| Cloudflare           | No machine to look after, and your phone reaches it from anywhere | Anyone can open the sign-in page, only you can sign in |

You can move later. To use Tupa on your phone or with the Claude and ChatGPT apps, the server needs an HTTPS address. Cloudflare gives you one. For the other two, see [reach it from outside](#outside).

## Let your AI install it {#ai}

Give this to an AI that can use your computer, such as Claude Code or Codex:

```text
Set up Tupa for me. Follow https://tupa.one/setup.md
```

It asks where Tupa should live, shows you a plan and waits for your yes. At the end you get a link to create your account.

Keep passwords and keys out of the chat, and create the first account yourself.

## On your computer {#computer}

You need Git, [Node.js](https://nodejs.org) 24.11 or newer, and pnpm 12.30.1. This works on Mac and Linux.

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

Leave the terminal open. Tupa runs at `http://localhost:8787` until you press Ctrl+C, and the last command starts it again. Your records and files are in the folder `.tupa-cloud`.

## On a NAS or home server {#nas}

You need Docker with Compose. In the folder of Tupa, run:

```sh
docker compose up -d --build --wait
```

It starts again by itself after a restart. Your records and files are in the Docker volume `cloud-data`. `docker compose down` stops Tupa and keeps them. Never add `-v`, because that erases them.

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

## Create the first account {#account}

In a second terminal, in the same folder, ask for a setup link:

```sh
node scripts/setup.mjs --link
```

Add `--nas` for Docker or `--worker` for Cloudflare. Open the link and [create your account](docs:first-steps). It works for ten minutes, and whoever opens it first owns the server, so send it to nobody.

On a NAS without a screen, follow the [guide for a headless NAS](repo:docs/operate/setup.md#nas-or-docker).

## Reach it from outside {#outside}

A server at home listens only to its own machine. Don’t open a port on your router. These two ways are safer:

- **For your own devices**, [Tailscale](https://tailscale.com) gives the server a private HTTPS address. The [guide for a NAS](repo:docs/operate/cloud-nas.md) has the commands.
- **For the Claude and ChatGPT apps**, the address must be public, because they connect from their own servers. Cloudflare is the simplest way.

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
