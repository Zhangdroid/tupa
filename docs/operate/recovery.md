# Recover a local installation

For an additional encrypted copy of selected records from any app, see [Keep selected records in another place](record-copies.md).

These commands cover the Node server with its built-in SQLite and local file adapters. Use a dedicated `TUPA_DATA` directory. The copy contains every ordinary file there, including accounts, sessions, record history, object bytes, incomplete uploads, search indexes, the local bootstrap file and any undelivered outbox messages. Keep external configuration, credentials and the matching server release separately so you can start the restored installation with the same origin and settings.

A full backup is sensitive, unencrypted and installation-specific. Restrict directory access, encrypt offline copies, and keep an independent copy away from the host. The SHA-256 manifest detects accidental corruption. It cannot authenticate a backup from an untrusted party. Use [the portable archive](cloud-archive.md) for moving zone data across adapters. The plain local commands do not access remote storage. See below for explicit S3-compatible recovery. Extension-managed data needs a separate backup.

## Back up to local storage and Cloudflare R2

Use this plan for two independent encrypted copies. Keep the single-repository jobs below for installations without a plan. A sync replica or personal export cannot replace either copy.

### Prepare the repositories

Use Node.js 24.11 or later, restic and a matching checkout with `pnpm install --frozen-lockfile` and `pnpm build`. Work on a trusted operator machine. Create a private status directory (0700), a separate empty directory on the backup disk, an empty private R2 bucket and a private temporary directory on encrypted storage. Keep them outside the installation and separate from each other. Check that the disk is actually mounted. Budget for a plaintext capture, two simultaneous test restores and rehearsal space. Restic encrypts the repositories. The temporary files and restored installation are plaintext.

Set these variables for the operator. Give the Node server only the status location and, optionally, [management access](server-status.md#manage-backup-targets). Never share the backup credentials with the browser or web server.

```sh
umask 077
export TUPA_DATA=/srv/tupa/data
export TUPA_RECOVERY_STATUS=/srv/tupa/status
export TUPA_BACKUP_PLAN=/etc/tupa/backup.json
export TMPDIR=/mnt/private/scratch
```

Save the plan as a private file (0600). Replace the example account ID and bucket. Use short, non-sensitive target IDs since administrators see them.

```json
{
  "version": 1,
  "source": "local",
  "targets": [
    {
      "kind": "local",
      "id": "disk",
      "directory": "/mnt/backup/tupa",
      "passwordFile": "/etc/tupa/disk.password"
    },
    {
      "kind": "r2",
      "id": "offsite",
      "account": "0123456789abcdef0123456789abcdef",
      "bucket": "my-tupa-backups",
      "passwordFile": "/etc/tupa/offsite.password",
      "credentialsFile": "/etc/tupa/backup-r2.env",
      "policy": { "retryMinutes": 30, "uploadKiB": 2048 }
    }
  ]
}
```

Each password file contains a strong restic password. Use different passwords. The R2 credentials file contains the bucket-scoped S3 keys as `AWS_ACCESS_KEY_ID=...` and `AWS_SECRET_ACCESS_KEY=...` on separate lines, with an optional `AWS_SESSION_TOKEN`. Keep all these files private (0600) outside the source, status and repositories. Keep independent, protected copies of the passwords, plan, server settings, host secrets and release. Losing the passwords can make both copies unusable. Use a dedicated bucket per repository, separate from live objects. For another S3 service use `kind: "s3"` with `endpoint` (HTTPS origin) and `region` in place of `account`.

Initialize **only new** repositories. For existing ones start at `configure`. It reads each repository identity, rejects duplicates and applies the file's policies, replacing schedule edits made in Home. Run it again only when applying an operator change. A change of source, target ID, location or repository can reset receipts. Removing a target from the plan leaves its snapshots intact.

```sh
node scripts/tupa.mjs backups init disk
node scripts/tupa.mjs backups init offsite
node scripts/tupa.mjs backups configure
node scripts/tupa.mjs backups check
```

### Capture and verify

For a manual run, first stop **all** writers and automatic restarts. Only then attest that the installation is stopped for this invocation. Restart the service after the command, including on failure.

```sh
TUPA_BACKUP_STOPPED=1 node scripts/tupa.mjs backups backup
node scripts/tupa.mjs backups drill
node scripts/tupa.mjs backups status
```

On Linux, when the user unit `tupa.service` is the only writer, use `node scripts/tupa.mjs backups backup --systemd-user` instead. It pauses an active unit once, captures the data and resumes it before uploading. An inactive unit stays inactive. Monitor the service separately. After a power loss or forced termination check the service and remove leftover private staging files once the job is gone.

Each enabled destination gets the same capture when due together. The runner writes up to two copies concurrently. For each it restores the exact new snapshot with restic verification, compares the manifest and checks the installation and files. Failure returns a nonzero exit code and preserves each previous success. Use `backup offsite` with the same writer safeguards to retry just that target from a **fresh** capture. A `check` reads the repository identity. Only a backup tests writing. A `drill` rehearses the last verified snapshot in isolation. Allow for provider requests, transfer charges and downtime.

### Schedule the job

Run `sh scripts/ops/backup-job.sh` every five minutes with the operator environment above for that user unit. It invokes `tick --systemd-user` when the plan is set. Replace any old schedule for the same installation. For other hosts, arrange a safe writer pause and run `tick` with the same one-run attestation as a manual capture. Never leave a stopped flag permanently enabled. One runner owns a plan at a time. Keep its SQLite status directory on a local filesystem.

The default policy is `enabled: true`, `everyHours: 24`, `startHourUTC: 2`, `retryMinutes: 60`, `drillDays: 7` and `uploadKiB: 0` (unlimited). Override any subset per destination. Align intervals and UTC hours for paired backups. A poll takes queued work first, then due backups, then drills. The first drill becomes due after the first verified backup. If a poll starts a backup while a drill is already due, the runner rehearses the verified restore from that backup without a second download. Each job has its own result. A failed or interrupted rehearsal leaves the verified backup available. Failed backups and drills retry on a later poll. Changing bandwidth, retry delay or drill frequency keeps the next backup slot, including an overdue one. No snapshots are deleted automatically. Review capacity and retention separately.

For a Node source with external objects select `source: "s3"` and supply the live `TUPA_OBJECTS` and `TUPA_S3_*` settings. For Workers use `source: "d1"` on an external runner with `TUPA_D1_DATABASE_ID`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and the live bucket's S3 settings. Follow the D1 stop procedure below and set `TUPA_D1_STOPPED=1` only while writers are stopped. Workers cannot stop writers or run restic themselves.

### Recover from either target

On a trusted recovery host supply the plan and the selected target's secrets. No original status database is required. Choose a full snapshot ID and an absolute **new** directory outside all live data and repositories. A listing includes unverified snapshots. Use the ID recorded by a successful job when available.

```sh
node scripts/tupa.mjs backups list offsite
node scripts/tupa.mjs backups restore offsite FULL_SNAPSHOT_ID /mnt/private/recovered
node scripts/tupa.mjs rehearse --data /mnt/private/recovered
```

Substitute `disk` for a local restore. This recovers a local installation. Review the files, settings, origin and access before a separate cutover. Never point a test instance at the live object store or let it send pending messages.

## Before starting

1. Stop the service normally. Wait for all writers and indexers to exit. Disable automatic restarts. Keep the data directory, parent directories and backup location private and stable during the operation. A filesystem scan cannot reliably detect an idle live server.
2. Choose an existing, writable parent outside the source tree for each **new** destination. Do not pre-create the final directory. Avoid symlinks, hard links and special files. Allow enough free space for the full copy plus a temporary database copy in the system temporary directory.
3. Use Node.js 24.11 or later from the release checkout. These examples assume the installation lives at `/srv/tupa/data` and that `/mnt/private` is an existing private backup volume.

## Show backup and drill results in Home

For Node, create a dedicated private directory such as `/srv/tupa/status` (mode 0700) outside the data directory and restic repository. Give the job writer access and the server read access, for example with a read-only mount for the server. Set `TUPA_RECOVERY_STATUS` to its absolute path for both, adjusting for the mount. Each installation needs its own directory. Keep the restic password file, repository credentials, configuration and recovery keys separate from the web service. Keep an independent copy of the settings needed to rebuild the host.

Configure the encrypted restic repository described below first. For a manual trial keep all writers stopped during the save. Run these commands as the backup operator with a disposable destination.

```sh
export TUPA_RECOVERY_STATUS=/srv/tupa/status
node scripts/ops/care.mjs save /srv/tupa/data
node scripts/ops/care.mjs drill
node scripts/ops/vault.mjs list
node scripts/ops/care.mjs restore "$FULL_SNAPSHOT_ID" /srv/tupa/recovered-test
```

Select the full snapshot ID from the list for the last command. Restore refuses an existing destination. Inspect the new installation in isolation before any cutover. Follow the provider instructions below for `save-s3`, `save-d1` and `restore-s3`. Workers have no access to Node's private status directory.

The wrapper records only job state, start time and the last verified start time in `backup.json` and `drill.json`. The save must pass vault verification. The drill rehearses the latest snapshot with a maximum age of 36 hours by default. These files describe completed checks at a point in time. Losing the backup disk later can leave a previous success visible. Monitor the job exit codes independently, including failures before a receipt can be written.

For scheduled operation set the status directory in the daily backup and [weekly rehearsal](upgrade-rehearsal.md) job environments. Use `TUPA_REHEARSAL_SOURCE=vault` and `TUPA_MAX_BACKUP_AGE_HOURS=36` for the latter. Run the jobs at separate times. The supplied Linux wrappers opt into reporting when configured. Enabling Home alone does not schedule jobs.

## Back up and verify

```sh
node scripts/ops/recovery.mjs backup /srv/tupa/data /mnt/private/tupa-001
node scripts/ops/recovery.mjs verify /mnt/private/tupa-001
```

The archive contains `manifest.json` and `data/`. Verify again after copying to another disk. Verification checks the file list, byte counts and SHA-256 values, SQLite integrity and foreign keys, and the bytes behind stored blobs and uploaded parts. The CLI prints file and byte totals on success. Any nonzero exit requires investigation. Never run a server on the archive.

If `unclean_database` is reported, preserve a separate offline copy of the complete directory including SQLite sidecars. Do not delete the WAL, SHM or journal manually. Once all writers have stopped, use the previous working server release with the original configuration to let SQLite recover, then shut it down normally and retry the backup. If recovery fails, keep the damaged copy for diagnosis and restore a known-good backup.

## Restore and rehearse an upgrade

```sh
node scripts/ops/recovery.mjs restore /mnt/private/tupa-001 /srv/tupa/recovered
node scripts/ops/recovery.mjs upgrade /srv/tupa/recovered /srv/tupa/candidate
```

Restore verifies the copy before publishing the destination. To recover at the same version, use the restored directory with the matching server release. For an upgrade, run the second command from the new release. It also accepts the original stopped data directory as input. It checks that applied migration names form a prefix of this release's ordered SQL files, applies remaining migrations on a copy in one transaction, and validates the result. Use only trusted release files. The database records migration names and does not track historical SQL checksums.

Keep clients disconnected while you test a candidate. Point `TUPA_DATA` at it with the matching binary and original settings. Check `/health`, log in, compare a known zone, retrieve a file, search and inspect record history. Verify sync on a disposable client before allowing normal writes. Avoid exposing two copies of the same identity or resending restored outbox messages. Old backups may also revive revoked credentials or grants. Review these before reopening access.

If verification fails, stop the candidate, keep it for diagnosis and switch back to the untouched original directory with its original server version. A rollback loses writes accepted only by the candidate. Preserve such writes and reconcile them before cutover. Failed commands clean up their own staging directory. A process interruption can leave a private `.tupa-stage-*` sibling. Treat it as incomplete and retry with a fresh name.

## Recover missing files without rolling back records

When the current local database is intact, an older archive may contain the exact files it needs. Stop all writers and keep an independent copy of the original installation. Use a trusted, unpacked Tupa archive with \`manifest.json\` and \`data/\`. For an encrypted repository, use the selected target and full snapshot ID directly as shown below. Allow space for a full second installation. This command reads the stopped installation and archive and publishes a new directory only after verification.

\`\`\`sh
node scripts/ops/recovery.mjs repair /private/stopped-data /private/archive /private/repaired
\`\`\`

For a local installation with a [backup plan](#prepare-the-repositories), use either target after stopping writers and the timer. The command extracts the encrypted archive privately and removes it after verification. Keep the private scratch directory outside the source and destination.

```sh
TUPA_DATA=/private/stopped-data TUPA_BACKUP_STOPPED=1 \
  node scripts/tupa.mjs backups repair offsite FULL_SNAPSHOT_ID /private/repaired
```

The candidate retains the current database, sync history, settings, secrets and healthy files. Only a missing or corrupt blob or unfinished upload part can be replaced. Each must have the same storage key and digest in the verified archive, with the same size where recorded. The output counts the files recovered from each condition. The command cannot repair SQLite damage or a remote bucket in place.

- \`no_damaged_objects\` means the current database references no missing or damaged objects. Investigate connectivity, permissions or untracked files separately.
- \`repair_source_incomplete\` means the archive lacks an exact match. Try another verified snapshot. No partial candidate is published.
- \`archive_mismatch\` or \`archive_changed\` means the donor cannot be trusted. Check another copy before proceeding.

Follow the same isolated checks as [a full restore](#restore-and-rehearse-an-upgrade). Check recent records, attachments and access with clients disconnected. Cut over only after approval and keep the original for rollback.

## Opt-in startup backup

Set `TUPA_BACKUP_DIR` to a private existing directory outside `TUPA_DATA`. For containers, mount a separate persistent writable volume for this path. On Node startup, an existing local installation with pending migrations gets a new `pre-migration-*` archive. The server verifies it before opening writable storage, and startup stops on failure. This option requires the built-in local storage and no extensions. A fresh install or one already up to date gets no new snapshot.

Startup migrates the original directory in place. All pending local SQL migrations run in one transaction. With startup backups enabled, missing or out-of-order migration history blocks startup. Use the staged `upgrade` above when you want to test on a separate copy. For rollback after an in-place migration, stop the new server, restore the verified pre-migration archive to a fresh directory and start the old release there. Schedule regular stopped backups separately, retain known-good copies, and rehearse restoration periodically.

## Schedule a stopped backup

Use the host scheduler, for example a systemd timer, cron, launchd or Windows Task Scheduler. Run one job at a time in a maintenance window with access only to the service controls, data and backup directories. Have the job stop the server through its service manager, wait for a clean exit and run the following commands from the release directory. This example uses a POSIX shell.

```sh
set -eu
umask 077
archive="/mnt/private/tupa-$(date -u +%Y%m%dT%H%M%SZ)"
node scripts/ops/recovery.mjs backup /srv/tupa/data "$archive"
node scripts/ops/recovery.mjs verify "$archive"
```

Configure the job's cleanup step to restart the same release if the job stopped it, including on backup failure. Report either failure to the operator and check service health after restart. Replicate only verified archives. Track the last successful backup independently of the schedule and retain multiple versions. The CLI never deletes older copies.

## Rehearse with disposable data

After `pnpm build`, run `python3 -I -B scripts/verify/recovery-smoke.py` on macOS or Linux. It starts disposable loopback servers, simulates a release with a pending migration and restores its pre-migration snapshot. It verifies sign-in, original file bytes, history, search and continued sync through HTTP. The script uses the local Node release and CLI for process management. For the additional upgrade and rollback test in CI, run `python3 -I -B scripts/verify/recovery-smoke.py --previous` in a full checkout. This builds the pinned `31e36f9` server and workspace sources with the current external dependencies. The test creates disposable data under the old server, starts the candidate with the same files, checks existing sessions and the duplicate index, replays a lost acknowledgement and submits a queued update. It verifies that a stale change is rejected and a restart produces no duplicate. Finally it boots the older server against a restored copy of the pre-upgrade backup. Writes accepted after cutover are absent from that backup. Preserve and reconcile them before a real rollback.

The [portable HTTP and MCP suite](../../conformance/v1/README.md) runs separately against any implementation.

## SQLite with S3-compatible objects

Build the adapter with `pnpm build`. Stop the installation and its writers, including external maintenance jobs. Configure the existing S3 adapter in a private environment with `TUPA_OBJECTS=s3` and the source bucket credentials. For R2, use its S3-compatible endpoint and bucket credentials. The live Worker binding is not a local credential.

```sh
node scripts/ops/recovery.mjs backup-s3 /srv/tupa/data /mnt/private/complete
node scripts/ops/recovery.mjs verify /mnt/private/complete
```

The command reads each committed object and unfinished upload part referenced by the copied database. It checks the size where recorded and the SHA-256 hash, and materializes a full portable local installation backup. It does not list the bucket or copy unrelated objects. Ordinary `restore` can now recover to local disk with the built-in object adapter, even if the bucket is gone. To recover to another bucket, switch to the **destination** credentials and an empty private bucket supporting conditional PUT. Keep the target exclusive during recovery.

```sh
node scripts/ops/recovery.mjs restore-s3 /mnt/private/complete /srv/tupa/recovered
```

The command verifies the archive before writing. It reuses matching objects, creates absent objects with `If-None-Match: *`, reads them back and refuses mismatches. An interrupted attempt may leave verified objects in the destination. Retry with the same archive, bucket and an unused local target. Recovery publishes the local directory only after all objects pass. It retains the local file copies. Protect those copies, the repository and any temporary storage. Reconfigure the host for the intended destination and verify sign-in and attachment reads before switching over. No credentials are copied from environment variables.

Files over 32 MiB use native multipart transfers and streaming verification. The target needs migration `0047_media.sql`. For an older archive restore it to local disk first, upgrade a stopped copy and take a fresh verified backup. The destination rebuilds missing block receipts for older originals. Unfinished input parts survive. Provider-specific assembly sessions restart at the destination.

### New B2 destination

B2 may reject conditional writes. For a **new, empty, exclusive** private B2 bucket, set `TUPA_OBJECTS=b2` with the destination credentials in the environment. Stop writers and verify the archive as above. Run `node scripts/ops/recovery.mjs migrate-b2 /mnt/private/complete /srv/tupa/recovered`. This operation changes storage keys in a staging copy. It uses new random addresses and rereads the originals and pending parts before publishing the recovered installation. It cannot guarantee conditional creation on the provider. No other process may write to that bucket. A retry uses new keys, so inspect an interrupted destination for billable unused objects. Leave the source unchanged until you have checked records, thumbnails and originals on the recovered server.

### When an object is missing from S3 or R2

Keep writers stopped and preserve the current database, bucket and configuration. A failed capture is incomplete. Check that the source credentials, bucket, prefix and permissions match the installation. A read failure alone does not establish that bytes were lost.

If the storage service has an earlier object version, recover it to an isolated copy of the source bucket. Compare its key, byte length and SHA-256 with the current database reference. A verified older archive can also supply bytes for that exact reference. Never replace a newer database with the donor database to recover one file. Keep other current objects, including parts of unfinished uploads, in the copy.

Point the read-only source configuration at the isolated copy. Repeat `backup-s3` against the stopped SQLite database or [capture D1](#worker-disaster-recovery-to-an-independent-host) with `backup-d1`. Verify the complete archive and rehearse a restore to a fresh destination before switching. If no matching copy exists, preserve the current installation and assess the edits and files that a full restore would lose. Do not delete a reference to make a check pass.

## Encrypted snapshots and scheduled checks

Use a dedicated, initialized [restic repository](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) for each installation. The CLI was tested with restic 0.20.0. Set `RESTIC_REPOSITORY` to an absolute directory or remote repository and `RESTIC_PASSWORD_FILE` to an absolute, owner-only regular file. Keep both outside the data directory. Supply repository credentials separately from Tupa storage credentials. Do not set a password or password command in the environment. Escrow the repository password and original installation settings separately.

Stop all writers first. Set `TMPDIR` to a private, encrypted local volume outside the source and repository with space for several plaintext copies. A killed process may leave temporary directories. Inspect and remove abandoned staging directories securely before restarting jobs.

```sh
node scripts/ops/vault.mjs save /srv/tupa/data
node scripts/ops/vault.mjs list
node scripts/ops/vault.mjs verify "$FULL_SNAPSHOT_ID"
node scripts/ops/vault.mjs restore "$FULL_SNAPSHOT_ID" /srv/tupa/new
```

For SQLite with S3-compatible storage, use `save-s3` and the source settings above. Use `restore-s3` with destination credentials to recover objects remotely. All sources can restore to local files. A save succeeds only after [backing up](https://restic.readthedocs.io/en/stable/040_backup.html), [restoring the exact snapshot with verification](https://restic.readthedocs.io/en/stable/050_restore.html) and checking the Tupa manifest, database and objects. Keep the successful full snapshot ID in the job log. A failed job may leave an unverified snapshot. Listing a snapshot does not prove it was verified. The tool never initializes, prunes or deletes repository snapshots. Periodically test actual disaster recovery on an isolated host and check repository integrity using restic.

### Daily Linux example

For a single writer managed by `systemctl --user` as `tupa.service`, install these two files in the operator's user unit directory. Adjust paths, including PATH for Node, restic and flock. Supply the private environment file with absolute `TUPA_DATA`, `TMPDIR`, the two restic settings and any object storage settings. Use mode 0600. Keep the user's service manager running while logged out. This example takes the service offline for the entire job. Use a maintenance window and a separate watchdog for a host failure or a killed job.

```ini
# tupa-backup.service
[Unit]
Description=Back up Tupa and verify recovery

[Service]
Type=oneshot
EnvironmentFile=%h/.config/tupa/backup.env
WorkingDirectory=/srv/tupa
ExecStart=/bin/sh /srv/tupa/scripts/ops/backup-job.sh
```

```ini
# tupa-backup.timer
[Unit]
Description=Daily Tupa recovery rehearsal

[Timer]
OnCalendar=*-*-* 03:00:00

[Install]
WantedBy=timers.target
```

Reload with `systemctl --user daemon-reload`. During a maintenance window, run `systemctl --user start tupa-backup.service`, inspect the journal for a successful snapshot and check the original service. Enable with `systemctl --user enable --now tupa-backup.timer`. Monitor failures and missing daily successes independently. The job takes an exclusive lock, stops an active service and attempts to restart it on normal exit, error or termination. It leaves an inactive service stopped. Do not use this wrapper for multiple writers or an external restart supervisor.

## Worker disaster recovery to an independent host

This procedure moves a stopped Workers installation using D1 and R2 (or S3) to standalone SQLite and local or S3-compatible objects. It preserves account credentials, changes, sessions and private grants. It does not provision resources, write to the source database, copy deployment secrets or import into another D1 database. Custom extension tables and other external services require a separate plan.

1. Preserve the original `TUPA_PEPPER`, origin, deployment configuration and release separately. Without the exact pepper, the original passwords cannot be verified. Do not put deployment secrets in the backup directory.
2. Quiesce every writer including scheduled Workers, indexers, object cleanup and external clients. Keep them stopped until the command finishes. Use a private, encrypted scratch volume and an existing trusted backup destination. Budget for D1 queries, object reads and network transfer.
3. Run `pnpm build` in a matching release checkout. Supply `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` with D1 query access and the read-only S3-compatible source settings above. Pass the D1 database UUID as the source. Set `TUPA_D1_STOPPED=1` only once writers are stopped. Use one of the two options below.

```sh
node scripts/ops/recovery.mjs backup-d1 "$DATABASE_ID" /mnt/private/from-worker
node scripts/ops/vault.mjs save-d1 "$DATABASE_ID"
```

4. Restore using the corresponding local or S3 restore command. Configure the recovered Node service with the original `TUPA_PEPPER` and `TUPA_ORIGIN`. Review old access grants and sessions offline. Test sign-in, history, search, file bytes and a new edit before switching clients. Ensure only one host accepts writes.

The reader uses the [D1 query API](https://developers.cloudflare.com/api/d1/methods/query/). [D1 SQL export has restrictions with virtual tables](https://developers.cloudflare.com/d1/best-practices/import-export-data/). The reader compares the full migration list, copies ordinary application rows in pages, preserves sequence counters and checks a second scan for differences. Two reads cannot guarantee a consistent point in time with live writers. It recreates triggers from the trusted release and rebuilds both full-text indexes locally. It refuses mismatched migrations, unsupported tables and malformed or incomplete data. Do not drop source indexes. The supplied rehearsal uses a local Worker, D1 and R2 and a simulated REST transport.

```sh
node scripts/verify/roundtrip.mjs --recovery
```
