# Run Tupa

Choose where to keep your data. These are the defaults. [Mix hosts, object stores and models](portability.md) independently. Each option runs the same API. No AI account is required.

| Pick          | Best for                   | Where data lives                           | Network                                        |
| ------------- | -------------------------- | ------------------------------------------ | ---------------------------------------------- |
| This computer | A first look or a Mac mini | SQLite and a file directory                | Loopback                                       |
| NAS           | A server you leave on      | A named Docker volume                      | Loopback until you configure remote access     |
| Cloudflare    | A managed installation     | D1 and a private R2 bucket in your account | Public HTTPS endpoint with closed registration |
| AWS (new)     | A fixed monthly price      | SQLite and files on one Lightsail machine  | Public HTTPS endpoint with closed registration |

## Start with an agent

Give a coding agent this request. It works before you have the source.

> Set up Tupa for me. Follow https://tupa.one/setup.md

The address serves [these instructions](agent-setup.md) from the latest release of the website. The agent asks where your data should live, shows a plan, installs and checks the server, and leaves the first account to you.

`node scripts/start.mjs --plan --json` prints the options for tools. It uses Node.js 24.11+ without installing packages, and reports required tools, exposure, planned changes and missing secret names. It never signs in or contacts a model.

## Configure once

AI is optional and off on a fresh install. For a persistent choice, copy [.env.example](../../.env.example) to a private `.env` in the project root only if one does not already exist. Restrict access to your account. Keep the file out of version control. Set `TUPA_AI` as described in [model setup](../memory/cloud-ai.md). A shell variable takes precedence over the file. The flag `--ai` overrides this choice for one command. A plan reports names only and omits the apply command until the required inputs exist.

```sh
node scripts/start.mjs local --ai openai --plan --json
node scripts/start.mjs local --plan --json
node scripts/start.mjs local --apply
```

The first command previews a hosted option. The next two use your saved settings. Running without `--apply` leaves the installation unchanged. The installer verifies `/health` and the refusal of anonymous reads on `/v1/records`. Use `--check` to repeat those checks. This does not test model credentials.

### This computer

On Mac, Windows or Linux, run `node scripts/start.mjs local --apply` with Node.js 24.11+ and [pnpm](../../package.json). Leave the terminal open. Tupa listens at [localhost:8787](http://localhost:8787). Stop it with Ctrl+C. Restart with the same command. Records and files live under `.tupa-cloud` unless you set `TUPA_DATA`. Set `PORT` for a different port. It prints a link to create the owner account. `node scripts/setup.mjs --link` makes a new one with the same settings. See [account setup](../access/cloud-auth.md).

### Rehearse a fresh local install

Run `python3 -I -B scripts/verify/install-smoke.py` on macOS or Linux from a trusted full checkout after installing the locked dependencies once. The command exercises committed HEAD in a temporary directory without the existing installation, local edits, personal configuration or an inherited model setup. It expects Node and pnpm on PATH and an already populated pnpm store. No new infrastructure is provisioned.

The rehearsal checks a rejected configuration before installation, applies the local setup plan on loopback, verifies closed registration, creates the initial owner with the setup helper, checks a stopped database and signs back in after restart. A successful run covers local provisioning on this machine. Test NAS, Workers and remote providers separately. For Windows, start the workflow **Windows** under Actions on GitHub. It follows the guide on a new machine, up to the sign-in at Cloudflare.

### NAS or Docker

Run `node scripts/start.mjs nas --apply` on the Docker host. For local AI, see [the model setup](../memory/cloud-ai.md) before starting. If it has no Node.js installation, use Docker Compose v2 directly from the checkout.

```sh
docker compose up -d --build --wait
```

Then print the link to create the owner account:

```sh
docker compose exec cloud node setup.mjs --here --link
```

Open it on any device that reaches the address in it. The address is `TUPA_ORIGIN`, or `http://localhost:8787` without that setting. For a NAS without a screen, first set up [its private address](cloud-nas.md#owner-access), which is also the one to enroll a passkey at. `node scripts/setup.mjs --nas --link` does the same where Node.js is installed. Without `--link`, both ask for an email and a password in the terminal.

The `cloud-data` volume mounts at `/data`. Stop with `docker compose down`. Keep the volume. See [private access and guest tunnels](cloud-nas.md) to connect Tailscale or Cloudflare Tunnel.

### Cloudflare

The installer targets **new installations** on workers.dev. Use a fresh checkout. Turn on R2 in the [dashboard](https://dash.cloudflare.com/?to=/:account/r2/overview) when using the default file store. Cloudflare asks for a payment method there. To keep files at Backblaze B2 instead of R2, read [Keep files at another service](file-stores.md) first. [What it costs](https://tupa.one/docs/cost) lists the free allowances.

1. Run `pnpm install --frozen-lockfile` and `pnpm exec wrangler login`. If Wrangler lists multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` for the intended account.
2. Run `node scripts/start.mjs cloudflare --worker tupa --plan --json` with a new name. It becomes the start of the address and the name of the Worker and D1. The installer looks up your workers.dev subdomain. A whole hostname such as `tupa.your-subdomain.workers.dev` works too. The bucket uses the same name with `-files` appended.
3. Review the plan. Run its `apply` command after authorizing any costs and the transfer of the selected model settings as Worker secrets. The installer checks for collisions, provisions D1 and the default R2 bucket (skipped for an existing S3 store), applies migrations and publishes the Worker. It checks the published URL against the expected hostname, waits until the new database answers every time and prints the link for the owner account.
4. Keep an encrypted backup of `server/.wrangler/install-secrets.json`. Losing or changing the pepper prevents verification of existing passwords. Run `node scripts/setup.mjs --worker --link` for a new link.

The installer refuses to reuse a checkout with saved deployment state. If provisioning stops partway through, inspect the dashboard for already created resources. The installer never deletes remote resources automatically. Keep both the deployment configuration and secrets. Verify the account, hostname and resource identities before continuing manually.

### AWS

Run `node scripts/start.mjs aws --region us-west-2 --address tupa.example.com --plan --json` with a region near you and a hostname you own. The machine costs about $7 a month. See [Tupa on AWS](aws.md) for prices, the steps, updates and removal.

### Existing installations

Use `--check` to verify an existing service. For example, run `node scripts/start.mjs cloudflare --worker tupa --check`. This checks HTTP readiness and anonymous access without creating an account. Existing installations keep their passwords, passkeys and IDs.

Back up before upgrades. For a guided Cloudflare installation, review `server/wrangler.generated.json` and confirm its account, Worker, D1 and bucket before updating. Apply append-only migrations and deploy with that same configuration.

```sh
pnpm exec wrangler d1 migrations apply DB --remote --config server/wrangler.generated.json
pnpm exec wrangler deploy --config server/wrangler.generated.json --keep-vars --strict
```

A Worker rollback does not roll back SQL. Never rotate an existing pepper during deployment. The older `pnpm cloud:deploy` and `pnpm cloud:setup --dev` commands remain available for the development Worker. Set `TUPA_ORIGIN` when deploying it. If the address is a subdomain of a domain in the same Cloudflare account, such as `https://my.example.com`, the deployment also creates its DNS record and certificate. Choose the address before creating a passkey, because passkeys work only at that address. Use [archives](cloud-archive.md) to move a zone to a different host. Archive exports exclude credentials and sessions. For Node with local SQLite and files, follow the [backup, restore and upgrade guide](recovery.md). Set `TUPA_BACKUP_DIR` to an existing private directory outside the data directory to require a verified snapshot before applying pending migrations. Stop other writers first. Protect backups like the running installation. They include sessions and may include account recovery material.

## Configure integrations

Start with [sharing](../access/cloud-sharing.md), [MCP](../memory/cloud-mcp.md), or [model profiles](../memory/cloud-ai.md). To extend the backend, see [contracts and adapters](../build/extensions.md).

## Operator CLI and redacted diagnostics

From the release checkout, use `node scripts/tupa.mjs --help`. The subcommands `setup`, `archive`, `recovery`, `vault` and `connect` forward arguments and exit status to the existing tools. Their normal permissions and side effects apply. Build before using the file connector or the [app starter](../build/app-kit.md). The [rehearse command](upgrade-rehearsal.md) verifies an upgrade or the latest backup in scratch storage. For example, `node scripts/tupa.mjs setup local --plan --json` prints a deployment plan.

For offline runtime checks and fixed troubleshooting guidance without metrics, use [`doctor --agent`](agent-diagnostics.md). Use `doctor` for a versioned JSON report. It accepts one or more explicit targets and never repairs or deploys anything. Only the health probe makes a network request.

```sh
node scripts/tupa.mjs doctor --origin https://cloud.example.org
node scripts/tupa.mjs doctor --config /private/config.env
node scripts/tupa.mjs doctor --data /srv/tupa/stopped --archive /private/backup --json
```

- `--origin` checks the public health contract over HTTPS or loopback HTTP without credentials or redirects. A passing response does not validate a login, database, model or stored file.
- `--config` checks a selected environment file's built-in object driver settings without shell overrides or remote access. Extension-managed configurations need separate checks.
- `--data` requires a stopped, trusted standalone installation with local files. Follow [recovery precautions](recovery.md). Use a private encrypted temporary volume outside the source. The check reads all files, validates referenced original objects and unfinished parts, checks SQLite integrity and foreign keys on a temporary copy, compares release migrations and reports aggregate memory job counts. Make a complete backup first for remote objects.
- `--archive` verifies a local installation backup including the manifest. A valid archive does not establish freshness. Keep successful snapshot timestamps separately.

Exit 0 means all requested checks passed. Exit 1 indicates attention or failure. Exit 2 indicates invalid usage or a missing runtime. Report only the fixed issue codes when asking an agent for help. Counts and byte totals can themselves be sensitive. Never share the environment file, credentials or private paths. On migration drift, rehearse an upgrade on a copy. On missing originals or a corrupt database, stop writes and verify an independent backup. Repeated memory failures need an operator review before reindexing.

## A sandbox to try the first setup

A sandbox is a separate server that its owner can erase and set up again. It has its own Worker, database, file storage and secrets, all named `tupa-sandbox`, so erasing it cannot reach another installation. Put only test data in it. It keeps the usual 1 GiB for files, because it often shares a free plan with the real server. Its setup link works for a day instead of ten minutes. It needs a domain in the same Cloudflare account and a signed-in Wrangler.

```sh
export TUPA_ORIGIN=https://sandbox.example.com
node scripts/deploy/sandbox.mjs deploy # Creates what is missing, then deploys
node scripts/deploy/sandbox.mjs link   # Prints a setup link for a sandbox without an owner
node scripts/deploy/sandbox.mjs reset  # Erases every account and file, then prints a setup link
```

The signed-in owner can also erase it with `POST /v1/auth/sandbox/reset`. That route exists only when `TUPA_SANDBOX` is `true`.
