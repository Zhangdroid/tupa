---
name: Install Tupa
title: Move in | *in a few minutes*
lead: Let *your AI* do it, or follow the steps yourself. Every way runs *the same Tupa*.
about: On your computer, a NAS or Cloudflare
---

## Choose a place {#where}

![Tupa can live on your computer, on a NAS at home or on Cloudflare](draw:places)

You can move later. All three run the same Tupa, and for most people each of them costs [little or nothing](docs:cost). To look around first, [try the demo](https://demo.tupa.one).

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

You installed Tupa by hand? The link stands at the end of what the installation prints. For Docker, or when the ten minutes are over, [make a new one](docs:problems#link).

## On your computer {#computer}

You need Git, [Node.js](https://nodejs.org) 24.11 or newer, and pnpm 12.30.1. This works on Mac, Windows and Linux. On Windows, use the Command Prompt, because PowerShell may refuse to run `npm`.

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

After a minute or two it prints the link for your account. Leave the terminal open. From then on, Tupa is at `http://localhost:8787`.

- **Stop it** with Ctrl+C. The last command starts it again.
- **Your data** is in the folder `.tupa-cloud`.

## On a NAS or home server {#nas}

You need Docker with Compose. In the folder of Tupa, run:

```sh
docker compose up -d --build --wait
docker compose exec cloud node setup.mjs --here --link
```

The second line prints the link for your account. If you want to use Tupa on your phone too, [choose its address](#outside) before you open the link.

- **Stop it** with `docker compose down`. Never add `-v`, because that erases your data.
- **After a restart** of the machine it starts by itself.
- **Your data** is in the Docker volume `cloud-data`.

## On Cloudflare {#cloudflare}

You need a [Cloudflare account](https://dash.cloudflare.com/sign-up) and the same tools as [on your computer](#computer).

1. **Turn on R2** in the Cloudflare dashboard. It keeps your files. Cloudflare asks for a payment method there, but the first 10 GB [are free](docs:cost#cloudflare).
2. **Get Tupa**, with the first three commands [for a computer](#computer).
3. **Sign in and install.** The third line only shows the plan, and the last one carries it out. It takes about five minutes.

```sh
pnpm install --frozen-lockfile
pnpm exec wrangler login
node scripts/start.mjs cloudflare --worker tupa --plan
node scripts/start.mjs cloudflare --worker tupa --apply
```

`tupa` becomes the start of your address, such as `tupa.example.workers.dev`. Choose a name to keep. At the end you get the link for your account.

Afterwards, keep a private copy of `server/.wrangler/install-secrets.json`. Without it, nobody can sign in with a password after a move or a repair.

## On AWS {#aws}

This way is new and has not run in a real AWS account yet. It rents one small machine for [a fixed price](docs:cost#aws), and you need a hostname of your own. The [guide for AWS](repo:docs/operate/aws.md) has the steps.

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
