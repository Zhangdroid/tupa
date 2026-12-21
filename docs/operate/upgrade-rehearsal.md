# Check an upgrade and rehearse recovery

Use a trusted checkout of the candidate release, Node 24.11 or later and a private, encrypted scratch volume. Run as an unprivileged operator. Set `TMPDIR` (or the platform's temporary directory) outside the installation, backup directories and vault repository. Allow space for several unencrypted copies. Follow the [recovery precautions](recovery.md) first. A process killed during cleanup can leave private files in temporary storage.

## Before upgrading

1. Preserve the old release, configuration, secrets and an independent verified backup. Do not send data directories, credentials or SQL output to an agent.
2. Run [doctor](setup.md) on the candidate configuration. For standalone SQLite and local objects, stop all writers before using `--data`. A completed Tupa archive can be rehearsed while the service is running.
3. Check compatibility and then run the migration rehearsal. Choose **one** input per invocation.

```sh
node scripts/tupa.mjs rehearse --data /srv/tupa/stopped --check
node scripts/tupa.mjs rehearse --archive /mnt/private/backup --check
node scripts/tupa.mjs rehearse --archive /mnt/private/backup
```

A stopped installation is backed up to temporary storage. Both input forms restore the data to a private scratch directory. The check verifies archive contents, referenced objects and unfinished parts, SQLite integrity, foreign keys and the applied migration prefix. It builds the expected schema for that prefix in memory from trusted release SQL, then compares the stored schema definitions. Changes to old migration filenames or schema definitions block the rehearsal. This check cannot prove that historical SQL files had identical bytes. A custom schema or equivalent SQL formatted differently can also cause `schema_drift`. Investigate with the previous release instead of editing migration history.

`--check` reports pending migration counts without applying pending SQL. Omit it to run those migrations on another temporary copy, check the final schema and compare pre-existing table columns and rows across the migration. For the document indexing backfill in migration 0015, new job keys are allowed. Every pre-existing job must retain its operation, lease, due time and retry count. New tables and new columns are outside the row comparison. Other changes to existing table data, including normalization, require review. The tool never modifies the source, starts a server, switches production data directories or deploys a release. It removes the scratch copies on normal completion and handled errors.

Use complete local archives for remote-storage installations, including those produced by `backup-d1` or `backup-s3`. The rehearsal targets the standalone recovery copy. It cannot establish that a Worker deployment, external object adapter or extension will run correctly. Run the [disposable HTTP recovery smoke test](recovery.md) and release checks as well. For rollout and rollback, follow [the staged upgrade procedure](recovery.md#restore-and-rehearse-an-upgrade).

## Verify the latest backup on a schedule

Use a directory dedicated to completed Tupa archive directories or a dedicated [restic vault](recovery.md#encrypted-snapshots-and-scheduled-checks) for one installation. Specify the maximum age that meets your recovery goals. The examples use 36 hours.

```sh
node scripts/tupa.mjs rehearse --latest-archive /mnt/private/archives --max-age-hours 36
node scripts/tupa.mjs rehearse --vault-latest --max-age-hours 36
```

The archive selector orders non-hidden direct subdirectories by `manifest.json` modification time. Preserve timestamps when copying. That time is a freshness signal and cannot authenticate a backup. The vault selector uses the newest tagged snapshot time and restores that exact full ID through the existing vault tool with verification. It uses the configured restic repository, which may require remote reads and transfer charges. Neither selector silently falls back to an older backup. A missing, ambiguous, future-dated, stale or corrupt newest backup fails the job.

### Linux timer example

The included job shares the existing user backup lock. It does not stop or restart the running service. Have the service manager provide a private `XDG_RUNTIME_DIR` and a PATH containing Node and `flock`. Create an owner-only environment file for the timer.

```ini
TMPDIR=/mnt/encrypted/scratch
TUPA_REHEARSAL_SOURCE=archives
TUPA_ARCHIVE_DIR=/mnt/private/archives
TUPA_MAX_BACKUP_AGE_HOURS=36
```

For the vault, set `TUPA_REHEARSAL_SOURCE=vault`, omit `TUPA_ARCHIVE_DIR` and supply the existing restic settings. Choose a schedule after backup completion. An overlapping backup makes the job exit unsuccessfully.

```ini
# tupa-rehearsal.service
[Unit]
Description=Verify restoration and upgrade of the latest Tupa backup

[Service]
Type=oneshot
WorkingDirectory=/srv/tupa
EnvironmentFile=%h/.config/tupa/rehearsal.env
ExecStart=/bin/sh /srv/tupa/scripts/ops/rehearsal-job.sh
```

```ini
# tupa-rehearsal.timer
[Unit]
Description=Weekly Tupa restore check

[Timer]
OnCalendar=Sun *-*-* 06:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

Install the unit files under the operator's user unit directory. After reviewing the paths, run `systemctl --user daemon-reload` and `systemctl --user start tupa-rehearsal.service`. Inspect the result before enabling the schedule with `systemctl --user enable --now tupa-rehearsal.timer`. On other hosts schedule the Node command directly and prevent overlapping jobs using the host scheduler.

## Interpret the result

The CLI writes one versioned JSON object to stdout. Check the process exit code and `ok`. A successful full run reports `mode: "rehearsal"`, `stage: "complete"` and the counts of applied and pending migrations **before** the simulated upgrade. Exit 1 indicates a failed check, exit 2 invalid arguments or runtime. On failure use the fixed `stage` and `issue` codes to locate the problem. `changed_data` means the original columns of existing tables did not match after migration. Retain the previous release until the discrepancy is understood. Monitor both failed jobs and missing successful runs independently. No scheduler is installed automatically.

## Verify the rollback point before cutover

For a stopped standalone installation with local files, create a
[separate archive](recovery.md) immediately before the planned upgrade.
Keep all writers stopped and use a private scratch directory outside both
inputs. Allow space for an additional full restore.

```sh
node scripts/tupa.mjs rehearse --data /srv/tupa/stopped --rollback-archive /mnt/backups/pre-upgrade
```

After rehearsing the migration, the tool restores the independent archive
to another fresh scratch directory. It compares all included paths, byte
lengths and SHA-256 values against the untouched snapshot of the stopped
source. It rechecks the migration prefix, database and old schema. Success
includes `rollbackVerified: true`. A valid archive from another point in time,
even a logically equivalent SQLite file with different bytes, fails with
`rollback_mismatch`. A damaged archive fails its own integrity check.

This local drill neither deploys a release nor switches the running server.
Retain the original executable, external configuration and keys separately.
Test the old binary on a disposable copy before cutover. If users have written
new data since the backup, reconcile those changes separately before any
rollback. An older snapshot cannot recover later edits.

## Monitor a host

Run a single probe from your own scheduler. Keep its output private. It contains
only status codes and aggregate measurements. Use the scheduler to alert on
nonzero exit codes or a missed run. No agent, service or webhook is installed.

```sh
node scripts/tupa.mjs monitor --origin https://cloud.example.org \
  --volume /srv/tupa --min-free-mib 2048 \
  --latest-archive /mnt/private/archives --max-age-hours 36
node scripts/tupa.mjs monitor --data /srv/tupa/stopped --max-pending 100
```

Only the explicit origin receives a request, an unauthenticated GET for
`/health` with no redirects. Choose the directory on the filesystem to measure.
The backup signal checks manifest modification times using the same selection
rules as scheduled rehearsal. Keep running actual recovery drills to detect
unreadable or damaged backups. Use `--data` only with a stopped local installation.
It includes storage and migration diagnostics, combined pending and failed
background and memory job counts. A failed job or a backlog above your chosen
threshold requires attention. Exit 0 means every requested signal is healthy,
1 signals an issue and 2 means invalid arguments or runtime.

## Check a release before scheduling an upgrade

Use a clean, trusted candidate checkout with local Git history. Record the
full installed commit during deployment. A scheduler can compare that commit
with the candidate and optionally restore and migrate a completed archive in
private temporary storage.

```sh
node scripts/tupa.mjs update-check --installed "$INSTALLED_COMMIT" --archive /mnt/private/backup
```

The command compares the local commits without fetching, switching versions,
installing dependencies or touching the running service. Pin the candidate
checkout for the duration of the check. It rejects divergent history, earlier
candidates, changes to existing SQL migrations and gaps in the sequence.
Review the dependency and v1 test changes separately. A clean result without
`--archive` only verifies the revision and migration plan. Neither mode
authenticates releases or asserts wire compatibility. Run the frozen suite
and review the proposed changes before approving a rollout.

Read `updateAvailable` in successful JSON reports. Exit 1 indicates a blocked
comparison or rehearsal. Exit 2 indicates bad arguments or runtime.
