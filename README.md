# Tupa

**Your plans, photos, mail and receipts in one private memory, on a server you own.**

![Photos, a hotel email, a boarding pass, a receipt and a calendar page dissolve into fine grains and flow into an arch with a lit door, labeled One private memory, on a server you own. Out of the door come a trip plan and an AI assistant that answers When can I check in? with From 3 PM and names the hotel email as its source.](docs/tupa.webp)

Tupa is a family of personal apps that share what they know. You decide which people, apps and AI models can see what.

### [Learn more at tupa.one](https://tupa.one)

## Run your own

You need Node.js 24.11+ and pnpm 12.30.1. AI is optional and off by default.

```sh
node scripts/start.mjs local --apply
```

Or ask a coding agent:

> Set up Tupa for me. Read AGENTS.md, show me the plan first, and leave the first account for me to create.

The [setup guide](docs/operate/setup.md) covers the first account, a NAS, Docker and Cloudflare. This repository holds the backend and the shared design base. The apps are still being built.

[All guides](docs/README.md) · [Build an app](docs/build/app-kit.md) · [Work in this repository](docs/build/repository.md)
