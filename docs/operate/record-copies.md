# Keep selected records in another place

Use Home → Server → Storage and copies to protect everything you own, one space or an app's record types. In Home → Your data, open a record to choose just that item, its type, its space, or a collection and its members. The original stays on the personal server. The operator connects the places once. Each stays idle until its owner reviews the count and original file size and confirms a rule. Closing the preview makes no change.

## What goes into a copy

- All owned spaces and record types are eligible, including custom app types, text, tombstones, and original files referenced by `payload.assetId`. A copy is a [portable archive](cloud-archive.md) of the selected records at a point in time in one space. Sessions, API keys, access grants, unreferenced blobs, derived indexes, device caches and edits still waiting on a device are outside it.
- App shortcuts cover that app's namespace and the listed shared types. For example Money and Trip both use purchases. Check the listed types in the preview. Data merely visible through a projection, guest link or another owner's membership stays with the owner.
- Rules add coverage. Removing an individual rule leaves matching collection, space and app rules in effect. The same original appears once per destination per space in a snapshot. Collections follow active membership links. A record selected on its own need not include its album or other linked items. When the archive requires a relationship endpoint or a participant that is missing, the runner blocks that space. Select the dependencies or the whole space and retry.
- Excluding an item overrides all the owner's selective copy rules. It also excludes records in that space using the identical original and direct relations to the item. Removing the exclusion can re-enable several destinations. The preview then counts the selection across those destinations. A transfer already in progress can finish. **Exclusions do not change primary sync, full installation backups, previous snapshots, or third-party jobs.** Check them separately for any requirement to keep data only on a NAS.
- A copy is verified when the trusted runner restores the encrypted snapshot into scratch space, checks the manifest, verifies the record set and hashes every original. A successful receipt belongs to that repository, zone, record and operation. New edits become pending while the previous recovery point remains visible. Deleting the primary later does not remove older snapshots. This is a history of successful runs, not every intermediate edit.

Keep a separate [full installation backup](recovery.md) if you need server accounts, configuration and history. Use independent keys, a separate failure domain, and a separate repository per owner and destination. An administrator with unrestricted storage credentials could remove snapshots. Protect repository access separately. Keep the recovery password and instructions somewhere accessible after losing the server.

## Connect a destination

Use a trusted, always-on machine with Node 24.11 or later, restic, and a matching checkout. A NAS can run the job for a Worker or Node source without a public inbound port. Use a separate private service environment per destination. The runner reads its environment directly. No Tupa session token is needed.

1. Use a new empty private repository directory, dedicated bucket or [dedicated drive folder](#google-drive-and-icloud-drive). Mount a NAS directory on the runner. Keep the password file and temporary directory outside the active installation and all repository roots. Use a private encrypted staging disk. If the runner shares the server's filesystem, set `TUPA_DATA` to the absolute server data directory so overlap checks can run.
2. Generate a unique password and a separate 32-byte random runner token. The following example creates two new files in a fresh directory. Keep these values private.

```sh
umask 077
mkdir "$HOME/tupa-family"
cd "$HOME/tupa-family"
openssl rand -hex 32 > password
openssl rand -hex 32 > token
export RESTIC_PASSWORD_FILE="$PWD/password"
export TUPA_COPY_TOKEN="$(cat token)"
export RESTIC_REPOSITORY=/mnt/nas/tupa-family
export TUPA_URL=https://cloud.example.org
```

3. For [Google Drive or iCloud Drive](#google-drive-and-icloud-drive), configure the remote below instead of using the NAS path. For a private S3-compatible target use `RESTIC_REPOSITORY=s3:https://ENDPOINT/BUCKET` with dedicated `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and the provider's region in `AWS_DEFAULT_REGION`. Use the account-specific S3 endpoint and region `auto` for R2. Backblaze B2 and OVHcloud can use their regional S3 endpoints. Keep the bucket separate from primary assets. The CLI also forwards B2 credentials for a native restic B2 repository.
4. From the checkout, run `node scripts/ops/copies.mjs init` once. For an existing repository use `identity`. The command prints a repository ID, a token fingerprint and, for drives, the detected `kind`. Obtain the owner's account ID from their authenticated `GET /v1/me`. It is distinct from the zone ID.
5. Apply migration `0048_copies.sql` after 0047. Set `TUPA_COPY_TARGETS` on Node or as a Worker binding to a JSON array like this, replacing every example value. Restart or redeploy the source. Never put the raw runner token, repository password or provider credentials in this array.

```json
[
  {
    "owner": "OWNER-UUID",
    "id": "home-nas",
    "kind": "local",
    "repository": "64-HEX-REPOSITORY-ID",
    "tokenHash": "64-HEX-TOKEN-FINGERPRINT"
  },
  {
    "owner": "OWNER-UUID",
    "id": "family",
    "kind": "b2",
    "repository": "ANOTHER-64-HEX-REPOSITORY-ID",
    "tokenHash": "ANOTHER-64-HEX-TOKEN-FINGERPRINT"
  }
]
```

Use distinct lowercase IDs, repositories and tokens. Supported kinds are `local`, `r2`, `b2`, `s3`, `ovh`, `google-drive` and `icloud-drive`. The repository ID pins the actual destination. Rotating the runner token requires a new fingerprint. Changing an ID or repository requires fresh consent. Remove a binding to stop that runner from reading new data. Retain the old repository for recovery.

## Google Drive and iCloud Drive

These are optional encrypted destinations for the same records and originals from every app. They appear in Home alongside a NAS or object storage. The personal server remains authoritative. The runner uses [restic over rclone](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html#other-services-via-rclone) to read back the remote snapshot. Pointing restic at a desktop sync folder can only verify that folder on the device.

Use a trusted private runner with both programs on PATH. The offline rehearsal uses restic 0.20.0 and rclone 1.76.1. For **each** drive, use a fresh private directory as in step 2, its own password and runner token, and one encrypted rclone config with exactly one remote. Keep the file outside the server data directory and synced folders. The runner needs write access for token refresh. Keep the config unlock secret separate from the file, the repository password and your account password.

1. In the private directory, run the commands below in a private terminal. In `rclone config`, set a configuration password **before** adding the remote. Name the remote `personal` and choose one backend from the table. Never send the interactive transcript or credentials to Tupa, an agent or a log.

   ```sh
   umask 077
   export RCLONE_CONFIG="$PWD/drive.conf"
   rclone config
   chmod 600 "$RCLONE_CONFIG"
   export RESTIC_REPOSITORY=rclone:personal:Tupa/Records
   ```

   | Destination                                                    | rclone configuration                                                                                                                     | Server kind    |
   | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
   | [Google Drive](https://rclone.org/drive/#drive-file)           | Choose `drive`, use OAuth and prefer `drive.file` for a fresh folder created by this client. Keep the same OAuth client ID for recovery. | `google-drive` |
   | [iCloud Drive](https://rclone.org/iclouddrive/) (experimental) | Choose `iclouddrive` with service `drive`. The Photos service is read-only and rejected. See the account access warning below.           | `icloud-drive` |

2. Inject the [configuration password](https://rclone.org/docs/#configuration-encryption) into the runner's `RCLONE_CONFIG_PASS` with a private secret manager. Keep `RCLONE_CONFIG`, `RESTIC_REPOSITORY` and the step 2 variables in this runner's environment only. Use a remote name starting with a letter, and simple nonempty path components containing letters, digits, hyphens or underscores. Inline options, parent paths and the drive root are rejected.
3. Resume at step 4 with `init` from the checkout. Copy the returned `kind`, `repository` and `tokenHash` into the server entry along with `owner` and a unique `id`. Changing between drives requires a fresh rule. Use a new repository for a new account. Never clone a live repository to use as another target.
4. Before selecting everything, approve a disposable note in Home. Run `save`, check its status, then use `list` and `verify` below. Rehearse recovery with the same account and credentials. Set a separate timer per drive. A successful receipt is a past restore check. Watch timer failures even when no records have changed.

**iCloud account access.** rclone uses the regular Apple Account password and two-factor authentication. An app-specific password will not work. Only use this connection on a runner you trust with that account. The [rclone iCloud guide](https://rclone.org/iclouddrive/#advanced-data-protection) describes the web access setting and trusted device approval with Advanced Data Protection. If those access requirements are unsuitable, choose a different destination. Keep an independent recovery copy. The documented trust period is 30 days, so plan for interactive reauthorization.

**Reconnect.** Stop that timer, use the same private config and run `rclone config reconnect personal:` in a private terminal. Recheck permissions, run `node scripts/ops/copies.mjs identity` and compare the kind and repository ID before resuming. Do not initialize an empty replacement after an authentication error. A failed pending job for one drive leaves the previous recovery point and other destinations alone.

## Run and monitor

After owner confirmation run `node scripts/ops/copies.mjs save`. Run this same command on a timer for **each** destination. For example, on a Linux runner with a private environment file for each target, use a separate locked cron entry in the service account's crontab. Adjust absolute paths and use a PATH containing Node and restic.

```sh
*/15 * * * * cd /srv/tupa && flock -n /srv/private/family.lock node --env-file=/srv/private/family.env scripts/ops/copies.mjs save
```

Use literal secret values in the private environment file. Protect it with mode 0600. Never source an untrusted shell file. An offline target does not block edits or other jobs. The next run retries failed or interrupted work. Monitor the exit code and timer as well as the latest verified date. The server cannot distinguish an offline runner from a stopped timer until a runner contacts it.

An unchanged space and plan are skipped. A change can require staging and reading the entire selected set in that space again. Allow enough free disk for both the archive and a test restore. The runner streams original files and restic deduplicates its stored content. A restarted job can download a file again. Reads and verification may incur retrieval and network charges. Set `TUPA_COPY_MAX_BYTES` to stop a job before fetching originals if the distinct originals in a space exceed that byte budget. It is not a storage bill cap. No automatic pruning is enabled.

## Recover without touching the original

The repository, its password file and its provider credentials suffice for recovery. On a new machine omit `TUPA_DATA` if the source is gone. Use a new absolute directory outside any existing installation. Snapshot IDs are returned in the owner's record detail API and by the list command.

```sh
node scripts/ops/copies.mjs list
node scripts/ops/copies.mjs verify SNAPSHOT
node scripts/ops/copies.mjs restore SNAPSHOT /private/restore/new-space
node scripts/ops/copies.mjs restore SNAPSHOT /private/restore/single RECORD_ID
```

The last command extracts a standalone record and its original. For a record with required references, restore its containing archive instead. A restore refuses existing paths. Inspect and verify the result, then use the [archive importer](cloud-archive.md) with an empty destination space. A separate restore leaves the live record and permissions unchanged. Periodically rehearse recovery. To test the integration without a live provider, build the server and run `node scripts/verify/copies.mjs` with restic on PATH. Add `--drives` with rclone on PATH to exercise encrypted configs, both provider types and recovery using local transport substitutes. This offline test does not validate provider authentication, quotas or network behavior.
