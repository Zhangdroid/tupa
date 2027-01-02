# Keep files at another service

Tupa keeps photos and other files apart from the records. On Cloudflare they go to R2, on your own machine to its disk. Both are fine for most people. This guide is for a large library, or for someone who does not want to enable R2. It covers Backblaze B2 and OVHcloud. For Amazon S3 and others, see [Run the same backend on different hosts](portability.md#worker-or-node-with-amazon-s3).

For encrypted backups of records and originals from any app, see [Google Drive and iCloud Drive](record-copies.md#google-drive-and-icloud-drive). These destinations run separately from primary file storage.

The large-file path has been exercised with local storage emulators. Live B2 and OVHcloud compatibility is unconfirmed.

## What it costs

US dollars a month before tax, for storage alone, from the [R2](https://developers.cloudflare.com/r2/pricing/) and [B2](https://www.backblaze.com/cloud-storage/pricing) price pages on 2026-12-22. Check them again before you decide.

| Files  | Cloudflare R2 | Backblaze B2 |
| ------ | ------------: | -----------: |
| 10 GB  |          Free |         Free |
| 50 GB  |         $0.74 |        $0.28 |
| 200 GB |         $3.52 |        $1.32 |
| 1 TB   |        $18.32 |        $6.88 |

The R2 prices are the ones that start on 2027-01-01 for new subscriptions and on 2027-03-15 for existing ones. Downloads from R2 are free. Downloads from B2 are free to Cloudflare, and elsewhere up to three times what you store.

## Before you choose

- All files live in one place. Tupa cannot spread them over several services.
- The built-in adapters advertise up to 128 GiB per file. Files over 32 MiB require resumable uploads. Capacity, host limits and browser storage can be smaller. The default R2 budget is 9 GB. Set `TUPA_FILES_LIMIT_GB` explicitly to change it.
- For an existing installation, stop writes and use [verified migration](recovery.md#sqlite-with-s3-compatible-objects). Changing the setting alone leaves old files unreachable.
- Backblaze can read what it stores, as Cloudflare can with R2. Tupa does not encrypt files itself.

## Prepare the bucket

The person does this in the [Backblaze console](https://secure.backblaze.com/user_signin.htm). Backblaze says that [an account needs no credit card](https://www.backblaze.com/blog/free-isnt-always-free-a-guide-to-free-cloud-tiers/) for the first 10 GB.

1. Create a bucket for Tupa alone and keep it **private**. Do not put your own name in the bucket name.
2. Open its lifecycle settings and choose **Keep only the last version**. B2 [keeps every version by default](https://www.backblaze.com/docs/en/cloud-storage-lifecycle-rules), so files you erase in Tupa would stay there and cost money. With this setting they are gone about a day later.
3. Note the endpoint of the bucket, such as `s3.us-east-005.backblazeb2.com`. The part in the middle, `us-east-005`, is the region.
4. Under **Application Keys**, [add a key](https://www.backblaze.com/docs/cloud-storage-create-and-manage-app-keys) for this bucket only, with **Read and Write**. The master key does not work here. The key is shown once.

## Install

Write these lines into the file `.env` in the Tupa folder. An agent may prepare the file, but the person fills in the last two lines. Never paste them into a chat. Git ignores this file.

```dotenv
TUPA_OBJECTS=b2
TUPA_S3_BUCKET=my-private-bucket
TUPA_S3_REGION=us-east-005
TUPA_FILES_LIMIT_GB=9
TUPA_S3_ACCESS_KEY_ID=
TUPA_S3_SECRET_ACCESS_KEY=
```

`TUPA_FILES_LIMIT_GB` is the most that Tupa keeps there. Without it the limit is 9 GB, inside the free 10 GB. Choose a higher number if you accept [what it costs](#what-it-costs): 200 allows a bill of about $1.32 a month. When the limit is reached, the administrator cannot add files until some are erased or the number is raised. Invited people keep their own small quota, which can go a little beyond it. Files of other programs in the same Backblaze account are not counted.

Then follow [the setup](setup.md) as usual. The plan names Backblaze B2, and lists what is missing. `--files b2` on the command line does the same as the first line.

Before it creates anything, the installer writes, reads and erases a small test file in the bucket, and stops if that fails. On a NAS it skips this, because Node.js may be missing there. Run the check yourself at any time, on a machine with the source and Node.js:

```sh
pnpm install --frozen-lockfile
node scripts/ops/check-files.mjs
```

On Cloudflare the key is stored as a secret of the Worker. Keep `.env` private, or remove the key from it after the installation if you have a copy elsewhere.

## OVHcloud

Use a private S3 bucket. Select `--files ovh` or set `TUPA_OBJECTS=ovh`. Set the same bucket, region, access key, secret and file budget as above. The default origin is `https://s3.<region>.io.cloud.ovh.net`. For another endpoint use the exact HTTPS origin from the console, without a bucket or path. The server signs path-style requests. Confirm that the region supports them.

Standard storage is the default. Set `TUPA_S3_STORAGE_CLASS=STANDARD_IA` only after reviewing the region's [retrieval charges and minimum retention](https://docs.ovhcloud.com/en/guides/storage-and-backup/object-storage/s3-choosing-the-right-storage-class-for-your-needs). It applies to new originals. Temporary upload objects stay in the default class. Reading backups, restoring, verifying and seeking may all incur charges.

## Before moving a library

Allow multipart initiation, upload, completion and abort in the private bucket. Configure the provider to expire abandoned multipart uploads after several days. Include temporary storage, requests, old versions and bandwidth in the budget. A copy of the original can coexist with all its parts. Large assemblies need sufficient Worker CPU. Test a representative file under the actual plan before relying on it.

On an empty disposable bucket, `node scripts/ops/check-files.mjs --large` writes just over 32 MiB in three native parts, checks the full digest and a range spanning two parts, then deletes the test object. The test can cost money. The installer only runs the small probe.

## Back up

[Backups](recovery.md#sqlite-with-s3-compatible-objects) read the files from B2 and can restore them to a disk. Use the dedicated `migrate-b2` procedure for a new, exclusive B2 destination. Restoring straight into a B2 bucket with `restore-s3` does not work: that command asks the service never to overwrite a file, and B2 [refuses such requests](https://lore.proxmox.com/all/20250728100154.556438-3-c.ebner@proxmox.com).
