<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/icon-dark.svg">
  <img src="docs/icon-light.svg" alt="" width="84">
</picture>

# Tupa

**One place you own, for all your apps and your AI. Open source, on your own server.**

[Website](https://tupa.one) · [Docs](https://tupa.one/docs) · [Demo](https://demo.tupa.one) · [Developers](https://dev.tupa.one)

<img src="docs/tupa.webp" alt="Photos, a boarding pass, a hotel email, a receipt and a bill flow as threads of light through a stone arch with a lit door: one place you own, on your computer, a NAS or Cloudflare. On the other side are windows, one for each app. Trip is lit, and Photos, Mail and Money are still dark. An AI is asked: When can I check in? From 3 PM, found in your hotel’s email." width="100%">

<br>

</div>

Your stuff is spread over dozens of services. Each keeps its own piece, on its own server, for its own subscription, and none of them knows the others. Tupa turns that around. What you keep goes into one place that belongs to you, and apps and AI come to it.

## Install it with your agent

Paste this into Claude Code, Codex or any other agent that can use your computer:

```text
Set up Tupa for me. Follow https://tupa.one/setup.md
```

It asks where Tupa should live, shows you a plan, and installs and checks it after your yes. At the end you open a link and create your account.

<details>
<summary><b>Install it yourself</b></summary>

<br>

You need Git, Node.js 24.11+ and pnpm 12.30.1 (`npm install --global pnpm@12.30.1`). On Windows, use the Command Prompt.

```sh
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

Open the link it prints at the end to create your account, and leave that terminal open. Tupa then runs at [localhost:8787](http://localhost:8787).

For a NAS, Docker or Cloudflare, follow the [install page](https://tupa.one/docs/install). For most people each of them [costs nothing or very little](https://tupa.one/docs/cost) a month.

</details>

## The idea

- **One memory.** Plans, photos, mail and receipts are records in one place, connected with each other and searchable together.
- **Many apps.** Each does one thing well and starts with what the others already know. The first is Trip. A new one takes one command to begin.
- **Any AI.** Connect Claude or ChatGPT, or use a model of your own. It sees only what you allow, and none is on until you say so.
- **Your server.** It runs where you like and can move. Apps also work offline, and you can take a full copy at any time.
- **Your people.** Share one trip with a link, and nothing else.

There is no subscription, no tracking and no feature behind a payment.

## Today and next

Tupa is young, and the foundation comes first.

|             | Works today                                                                                                                                             | Planned                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Server**  | Your computer (Mac, Windows or Linux)<br>A NAS or any machine with Docker<br>Cloudflare                                                                 | AWS, [ready to try](docs/operate/aws.md)<br>Other clouds |
| **Apps**    | Trip, for travel<br>Home, to see and manage everything you keep                                                                                         | Photos, mail, money, calendar and many more              |
| **Devices** | Any browser<br>iPhone, [Trip in the App Store](https://apps.apple.com/app/id6849414581)<br>Android 11 or later, [Trip as a beta](https://tupa.one/apps) | Home on iPhone and Android                               |
| **AI**      | Claude, ChatGPT and other MCP clients<br>An assistant in the web apps, with Anthropic, OpenAI, DeepSeek or a local model                                | The assistant on iPhone                                  |

## Find the code

[Products](apps) · [Self-hosted server](server) · [Public services](services) · [Commands](scripts/README.md) · [Repository map](docs/build/repository.md#repository-layout)

Shared libraries by scope — [Cross-platform](packages/shared) · [TypeScript SDK and schemas](packages/typescript) · [Web](packages/web) · [Apple](packages/apple) · [Android](packages/android) · [Design system](packages/design)

## Build on it

One command starts an app of your own, with sign-in, sync, offline use, settings and design already done:

```sh
pnpm new-app reading --name Reading
```

[Make an app](https://tupa.one/docs/build) · [API to try](https://dev.tupa.one) · [API and MCP](https://tupa.one/docs/developers) · [Technical guides](docs/README.md) · [Work in this repository](docs/build/repository.md) · [Contribute](CONTRIBUTING.md) · [Report a weakness](SECURITY.md)

## License

Tupa is free software under the [GNU AGPL 3.0](LICENSE). If you change it and let others use it over a network, share your changes with them. The parts for building your own app are under the MIT license, so your app can have any license: the [SDK](packages/typescript/sdk), the [record types](packages/typescript/schemas), the [compatibility tests](conformance) and the [examples](examples). [Work by others](THIRD_PARTY.md) keeps its own licenses. The name Tupa and its icons are not part of the license.
