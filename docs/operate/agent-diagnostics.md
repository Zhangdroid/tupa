# Local health checks for an agent

Use a trusted release checkout and Node.js 24.11 or later. These commands print JSON. They do not sign in, install packages, repair a database, run extensions, contact a model, restart a service or deploy changes. There is no Tupa-operated reporting service.

## Choose only the intended checks

Start with the offline runtime check.

```sh
node scripts/tupa.mjs doctor --agent
```

It exercises SQLite JSON functions, subsecond time and full-text search in memory. A passing runtime check says nothing about an installation. Add explicit targets as needed.

```sh
node scripts/tupa.mjs doctor --agent --config /private/config.env
node scripts/tupa.mjs doctor --agent --archive /private/verified-copy
node scripts/tupa.mjs doctor --agent --data /private/stopped
node scripts/tupa.mjs doctor --agent --origin http://127.0.0.1:8787
```

- `--config` reads the chosen environment file without shell overrides. It checks built-in storage settings, origins, listener ports, the configured time zone and basic model configuration. Custom profiles receive structural and endpoint checks only. Provider compatibility, secrets, endpoint availability and actual model capabilities remain unverified. The command never follows a database path, model URL or extension path from the file.
- `--archive` checks one completed local archive. This cannot establish freshness or prove that a production restore will succeed.
- `--data` requires a stopped, trusted standalone installation with local objects. Follow the [recovery precautions](recovery.md). Set a private, encrypted temporary directory outside the installation. The check uses a separate database copy and reads the local objects. For remote storage use a restored local backup.
- Only `--origin` makes a network request. Use an explicit HTTPS origin or loopback HTTP origin. The tool sends one credential-free request to `/health`, refuses redirects, limits the body to 4 KiB and checks the v1 service identifier. Never put credentials or private paths in an origin. A health response cannot establish account or data integrity.

## Interpret and share the result

The `agent` report contains `version`, `mode`, `ok`, `checks` and `guidance`. Each check has a fixed name, status and issue codes. Each guidance item pairs a code with locally defined advice. The output excludes paths, hostnames, server-provided text, counts, model IDs, credentials and record content. Review it locally before sharing. Even the presence of an issue can disclose operational information. The ordinary [doctor report](setup.md#operator-cli-and-redacted-diagnostics) retains local aggregate details.

Exit 0 means all selected checks passed. Exit 1 requests attention or reports an error. Exit 2 means the arguments or runtime prevented diagnosis. Treat external tool logs, raw configuration and backups as private. Do not paste them into a model.

1. For integrity failures preserve the original, keep writers stopped and verify an independent backup. A [storage report](storage-report.md) can explain discrepancies. It never authorizes deletion.
2. For migration drift check release compatibility and [rehearse the upgrade](upgrade-rehearsal.md) on copies.
3. For failed dispatches review [job history](../data/jobs.md) and the separate record queue. Resolve the cause before confirming any resume.
4. For listener, integration or credential settings, inspect the selected file locally with the operator. Repeat only the relevant checks after a separately approved fix.

## Reuse from operator scripts

```js
import { diagnose } from './scripts/ops/doctor.mjs';

const result = await diagnose(['--agent', '--config', selectedFile]);
if (result.error) {
  process.exitCode = 2;
} else if (!result.ok) {
  for (const { issue, advice } of result.guidance) console.log(issue, advice);
  process.exitCode = 1;
}
```

`diagnose` returns the result without logging or setting an exit code. Pass a constructed argument array from trusted local inputs. Do not let a remote response choose paths or request destinations.
