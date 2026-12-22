# Tupa

**Your plans, photos, mail and receipts in one private memory, on a server you own.**

![Mail, bookings, photos and receipts flow as threads of light into an arch with a lit door: one private memory, on a server you own. Out of it comes an answer. When can I check in? From 3 PM, found in your hotel’s email.](docs/tupa.svg)

Tupa is a family of personal apps that share what they know. You decide which people, apps and AI models can see what.

### [Learn more at tupa.one](https://tupa.one)

## Run your own

You need Git, Node.js 24.11+ and pnpm 12.30.1 (`npm install --global pnpm@12.30.1`). AI is optional and off by default.

```sh
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

When it says that Tupa is verified, leave that terminal open. In a second one, run `node scripts/setup.mjs --link` in the same folder and open the link it prints to create your account. Tupa then runs at [localhost:8787](http://localhost:8787), with Trip as its first app.

Or ask a coding agent:

> Set up Tupa for me. Read AGENTS.md, show me the plan first, and leave the first account for me to create.

The [setup guide](docs/operate/setup.md) covers the first account, a NAS, Docker and Cloudflare. This repository holds the backend, the shared design base and the apps. Tupa is young: Trip is the first app, and more are being built.

[All guides](docs/README.md) · [Build an app](docs/build/app-kit.md) · [Work in this repository](docs/build/repository.md) · [Report a weakness](SECURITY.md)

## License

Tupa is free software under the [GNU AGPL 3.0](LICENSE). If you change it and let others use it over a network, share your changes with them. The parts for building your own app are under the MIT license, so your app can have any license: the [SDK](packages/sdk), the [record types](packages/schemas), the [compatibility tests](conformance) and the [examples](examples). [Work by others](THIRD_PARTY.md) keeps its own licenses. The name Tupa and its icons are not part of the license.
