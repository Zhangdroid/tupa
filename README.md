<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/icon-dark.svg">
  <img src="docs/icon-light.svg" alt="" width="84">
</picture>

# Tupa

**Personal apps that share one private memory, on a server you own.**

[Website](https://tupa.one) · [Docs](https://tupa.one/docs) · [Demo](https://demo.tupa.one)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/tupa-dark.webp">
  <img src="docs/tupa-light.webp" alt="Trip, the first Tupa app, in a browser and on a phone, with sample trips. A suitcase with a small lit door stands beside it." width="100%">
</picture>

</div>

Your trips, photos, mail and receipts sit in a dozen accounts that don’t talk to each other. Tupa keeps them together in a place that is yours. Every app builds on the same memory, and you decide which people and which AI can see what.

## Install it with your agent

Paste this into Claude Code, Codex or any other agent that can use your computer:

```text
Set up Tupa for me. Follow https://tupa.one/setup.md
```

It asks where Tupa should live, shows you a plan, and installs and checks it after your yes. At the end you open a link and create your account.

<details>
<summary><b>Install it yourself</b></summary>

<br>

You need Git, Node.js 24.11+ and pnpm 12.30.1 (`npm install --global pnpm@12.30.1`).

```sh
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

When it says that Tupa is verified, leave that terminal open. In a second one, run `node scripts/setup.mjs --link` in the same folder and open the link it prints to create your account. Tupa then runs at [localhost:8787](http://localhost:8787).

For a NAS, Docker or Cloudflare, follow the [install page](https://tupa.one/docs/install).

</details>

## What you get

- **Your data stays yours.** One page shows everything you keep and who can open it. Take a full copy with you at any time.
- **Your AI works with it.** Claude or ChatGPT can read what you choose and write into Trip. AI is off until you turn it on.
- **Works offline.** Apps keep a copy on your device and catch up when you are back.
- **Share one thing at a time.** A link brings a friend into one trip and shows nothing else.
- **No subscription.** No license check, no tracking, and no feature behind a payment.

## Where it runs

| Your server is                   | Records and files are in | Status          |
| -------------------------------- | ------------------------ | --------------- |
| Your computer, Mac or Linux      | SQLite and a folder      | **Works today** |
| A NAS or any machine with Docker | SQLite and a volume      | **Works today** |
| Cloudflare                       | D1 and R2                | **Works today** |
| AWS                              |                          | Planned         |
| Other clouds                     |                          | Planned         |

Files can also be in Amazon S3, wherever the server runs. You can [move](https://tupa.one/docs/backup#move) from one place to another later.

Tupa is young, so here is the rest of it as it stands:

- **Apps:** Trip works on the web and on iPhone, where you build it from the source for now. Mail, photos and money are planned, and so are Android apps.
- **AI:** Claude, ChatGPT and other MCP clients can connect. The assistant inside the web apps uses Anthropic, OpenAI or DeepSeek with your own key, or a model on your own computer.

## Build on it

One command starts an app of your own, with sign-in, sync, offline use, settings and design already done:

```sh
pnpm new-app reading --name Reading
```

[Make an app](https://tupa.one/docs/build) · [API and MCP](https://tupa.one/docs/developers) · [Technical guides](docs/README.md) · [Work in this repository](docs/build/repository.md) · [Contribute](CONTRIBUTING.md) · [Report a weakness](SECURITY.md)

## License

Tupa is free software under the [GNU AGPL 3.0](LICENSE). If you change it and let others use it over a network, share your changes with them. The parts for building your own app are under the MIT license, so your app can have any license: the [SDK](packages/sdk), the [record types](packages/schemas), the [compatibility tests](conformance) and the [examples](examples). [Work by others](THIRD_PARTY.md) keeps its own licenses. The name Tupa and its icons are not part of the license.
