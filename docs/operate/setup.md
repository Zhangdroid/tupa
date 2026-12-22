# Run Tupa

Choose where to keep your data. These are the defaults. [Mix hosts, object stores and models](portability.md) independently. Each option runs the same API. No AI account is required.

| Pick          | Best for                   | Where data lives                           | Network                                        |
| ------------- | -------------------------- | ------------------------------------------ | ---------------------------------------------- |
| This computer | A first look or a Mac mini | SQLite and a file directory                | Loopback                                       |
| NAS           | A server you leave on      | A named Docker volume                      | Loopback until you configure remote access     |
| Cloudflare    | A managed installation     | D1 and a private R2 bucket in your account | Public HTTPS endpoint with closed registration |

## Start with an agent

Give your coding agent the repository and this request.

> Set up Tupa. Ask where my data should live and whether I want local AI, a hosted service, or neither. Use AGENTS.md to plan, tell me which permissions and keys I need, then verify the service.

Start with `node scripts/start.mjs --plan --json`. It uses Node.js 24.11+ without installing packages. Select the host. The planner reports required tools, exposure, planned changes and missing secret names. It never signs in or contacts a model.

### Agent checklist

1. Use the requested host and storage. If undecided, offer the planner's targets in the user's language and suggest a local trial. Default AI to off. Ask about providers only for hosted AI.
2. For [existing installations](#existing-installations), confirm the origin and resources and use `--check`. Never rerun first setup, replace a database or rotate secrets to clear an error.
3. For new installations, run `node scripts/start.mjs TARGET --plan --json`. Resolve missing tools, storage and AI requirements. Request only missing public fields. Keep credentials in private inputs, preserve existing configuration and rerun the plan. Never print secrets or put them in chat or commands.
4. Confirm the intended Docker host or cloud account. Let the user sign in. Verify local models separately and confirm large downloads. Explain persistence, exposure and costs. Obtain approval for any new charges or public exposure. Leave tunnels and inference off unless requested.
5. Run the plan's `apply` array as separate arguments. Keep a foreground server running. Verify with the same settings and `--check`. Report the service URL and storage location. Direct the user to the private setup helper for first-owner creation. Never ask for the password or run the helper on the user's behalf. Use `cloud:smoke` only on disposable installations.

## Configure once

AI is optional and off on a fresh install. For a persistent choice, copy [.env.example](../../.env.example) to a private `.env` in the project root only if one does not already exist. Restrict access to your account. Keep the file out of version control. Set `TUPA_AI` as described in [model setup](../memory/cloud-ai.md). A shell variable takes precedence over the file. The flag `--ai` overrides this choice for one command. A plan reports names only and omits the apply command until the required inputs exist.

```sh
node scripts/start.mjs local --ai openai --plan --json
node scripts/start.mjs local --plan --json
node scripts/start.mjs local --apply
```

The first command previews a hosted option. The next two use your saved settings. Running without `--apply` leaves the installation unchanged. The installer verifies `/health` and the refusal of anonymous reads on `/v1/records`. Use `--check` to repeat those checks. This does not test model credentials.

### This computer

Run `node scripts/start.mjs local --apply` with Node.js 24.11+ and [pnpm](../../package.json). Leave the terminal open. Tupa listens at [localhost:8787](http://localhost:8787). Stop it with Ctrl+C. Restart with the same command. Records and files live under `.tupa-cloud` unless you set `TUPA_DATA`. Set `PORT` for a different port. Use the same settings for the private first-account helper `node scripts/setup.mjs` if needed. See [account setup](../access/cloud-auth.md).

### Rehearse a fresh local install

Run `python3 -I -B scripts/verify/install-smoke.py` on macOS or Linux from a trusted full checkout after installing the locked dependencies once. The command exercises committed HEAD in a temporary directory without the existing installation, local edits, personal configuration or an inherited model setup. It expects Node and pnpm on PATH and an already populated pnpm store. No new infrastructure is provisioned.

The rehearsal checks a rejected configuration before installation, applies the local setup plan on loopback, verifies closed registration, creates the initial owner with the setup helper, checks a stopped database and signs back in after restart. A successful run covers local provisioning on this machine. Test NAS, Workers and remote providers separately.

### NAS or Docker

Run `node scripts/start.mjs nas --apply` on the Docker host. For local AI, see [the model setup](../memory/cloud-ai.md) before starting. If it has no Node.js installation, use Docker Compose v2 directly from the checkout.

```sh
docker compose up -d --build --wait
```

On a desktop Docker host, run `node scripts/setup.mjs --nas`. For a headless NAS, tunnel the loopback port from your computer with `ssh -L 8787:127.0.0.1:8787 user@nas`. In your own private terminal on the NAS, run `docker compose exec -T cloud cat /data/bootstrap` from the checkout. Then, in a checkout on your computer, run `read -rs TUPA_BOOTSTRAP && export TUPA_BOOTSTRAP`, paste the key and run `node scripts/setup.mjs`. Close that terminal afterwards. Never send the key to an agent. Pick a stable HTTPS origin before enrolling a passkey for remote access.

The `cloud-data` volume mounts at `/data`. Stop with `docker compose down`. Keep the volume. See [private access and guest tunnels](cloud-nas.md) to connect Tailscale or Cloudflare Tunnel.

### Cloudflare

The installer targets **new installations** on workers.dev. Use a fresh checkout, enable R2 when using the default file store and check your account limits. Configure your workers.dev subdomain in the Cloudflare dashboard. A public hostname can incur charges.

1. Run `pnpm install --frozen-lockfile` and `pnpm exec wrangler login`. If Wrangler lists multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` for the intended account.
2. Run `node scripts/start.mjs cloudflare --worker tupa.your-subdomain.workers.dev --plan --json` with a new hostname. The first label becomes the Worker and D1 name. The bucket uses the same name with `-files` appended.
3. Review the plan. Run its `apply` command after authorizing any costs and the transfer of the selected model settings as Worker secrets. The installer checks for collisions, provisions D1 and the default R2 bucket (skipped for an existing S3 store), applies migrations and publishes the Worker. It checks the published URL against the requested hostname before enabling the owner helper.
4. Keep an encrypted backup of `server/.wrangler/install-secrets.json`. Losing or changing the pepper prevents verification of existing passwords. Run `node scripts/setup.mjs --worker` privately to create the first owner if needed.

The installer refuses to reuse a checkout with saved deployment state. If provisioning stops partway through, inspect the dashboard for already created resources. The installer never deletes remote resources automatically. Keep both the deployment configuration and secrets. Verify the account, hostname and resource identities before continuing manually.

### Existing installations

Use `--check` to verify an existing service. For example, run `node scripts/start.mjs cloudflare --worker tupa.your-subdomain.workers.dev --check`. This checks HTTP readiness and anonymous access without creating an account. Existing installations keep their passwords, passkeys and IDs.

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

A sandbox is a separate server that its owner can erase and set up again. It has its own Worker, database, file storage and secrets, all named `tupa-sandbox`, so erasing it cannot reach another installation. Put only test data in it. Its setup link works for a day instead of ten minutes. It needs a domain in the same Cloudflare account and a signed-in Wrangler.

```sh
export TUPA_ORIGIN=https://sandbox.example.com
node scripts/sandbox.mjs deploy # Creates what is missing, then deploys
node scripts/sandbox.mjs link   # Prints a setup link for a sandbox without an owner
node scripts/sandbox.mjs reset  # Erases every account and file, then prints a setup link
```

The signed-in owner can also erase it with `POST /v1/auth/sandbox/reset`. That route exists only when `TUPA_SANDBOX` is `true`.
