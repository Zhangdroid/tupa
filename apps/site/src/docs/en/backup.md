---
name: Back up, update and move
short: Backup and updates
title: Keep it *safe*, | keep it *current*
lead: Nobody else has a copy. So make *a backup*, *test it* once, and update with an easy mind.
thing: nas
about: Backups, new versions and another host
---

## Two kinds of copies {#kinds}

![One person saves everything as a ZIP file. The server is backed up to another disk](draw:copies)

You save your own copy in the settings, under **Your data**. For the server, use the commands below.

Neither is encrypted. Keep them on another disk or in another place, and keep more than one.

## Back up your computer {#computer}

Stop Tupa with Ctrl+C first. Then name a folder that doesn’t exist yet:

```sh
node scripts/ops/recovery.mjs backup .tupa-cloud /Volumes/Backup/tupa-1
node scripts/ops/recovery.mjs verify /Volumes/Backup/tupa-1
```

To bring it back, restore it into a new folder and start Tupa with that folder:

```sh
node scripts/ops/recovery.mjs restore /Volumes/Backup/tupa-1 "$HOME/tupa-restored"
TUPA_DATA="$HOME/tupa-restored" node scripts/start.mjs local --apply
```

Try this once before you need it.

## Back up a NAS {#nas}

Everything is in the Docker volume `cloud-data`. Stop Tupa with `docker compose stop`, copy the volume with the backup program of your NAS, and start it again with `docker compose start`. Don’t copy it while Tupa runs, or the copy may be broken.

## Back up Cloudflare {#cloudflare}

Records are in a D1 database and files in an R2 bucket. The [recovery guide](repo:docs/operate/recovery.md) shows how to copy both into one backup that also starts on a computer. Keep `server/.wrangler/install-secrets.json` with it, or no password will work.

## Update {#update}

Make a backup first. Then get the new version in the folder of Tupa:

```sh
git pull
```

- **On your computer**, start it as before with `node scripts/start.mjs local --apply`. It brings your records to the new version by itself. If `TUPA_BACKUP_DIR` in `.env` names an existing folder, it makes a backup before it does.
- **On a NAS**, run `docker compose up -d --build --wait`.
- **On Cloudflare**, run these in the folder that you installed from:

```sh
pnpm install --frozen-lockfile
pnpm build:web
pnpm exec wrangler d1 migrations apply DB --remote --config server/wrangler.generated.json
pnpm exec wrangler deploy --config server/wrangler.generated.json --keep-vars --strict
```

An older version may not read what a newer one wrote. To go back, use the backup from before the update.

## Move to another place {#move}

![Everything leaves the old place as one ZIP file and is unpacked in the new one](draw:move)

Install Tupa at the new place and create your account there. Unpack your ZIP file, and each folder in `zones` is one part of your data. The [archive guide](repo:docs/operate/cloud-archive.md) shows how to check them and bring them in, one at a time.

Accounts, invitations and connected assistants don’t move along. Passkeys belong to the old address, so make a new one.
