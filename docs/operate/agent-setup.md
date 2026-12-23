# Set up Tupa: instructions for an AI agent

You are reading this because a person asked you to set up Tupa for them. Follow it from top to bottom. It needs no other page unless a step names one. The same text is at <https://tupa.one/setup.md> and in the source at `docs/operate/agent-setup.md`.

Tupa keeps a person's plans, photos, mail and receipts in one private memory, on a server they own. Its web apps come with the server. You install that server, check it and hand over a link. The person opens the link and creates the first account.

## Rules

- Speak the person's language and keep it short. Explain a technical word when you need one.
- Ask before you install a program, sign in anywhere, spend money or make anything public. One yes to the plan in step 3 covers everything the plan names.
- Never ask for a password, API key or recovery code in the chat, and never print one. The person types those into the program or web page that needs them. The setup link in step 6 is the one exception.
- Never delete or replace an existing Tupa folder, database, bucket or secret to get past an error.
- Report only what you checked. If a step fails, say which one and what it printed, without secrets.

You need a terminal on the computer where Tupa will run, or on one that can reach it. If you have none, say so and suggest a coding agent such as Claude Code or Codex. Do not claim to have installed anything. A temporary cloud workspace is no place to run Tupa, because the data would disappear with it.

## 1. Ask

Ask where Tupa should live. Suggest a trial on this computer if they are unsure.

| Place                | Good for                                   | They need                                                                        | Reachable from                              |
| -------------------- | ------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------- |
| This computer        | A first look                               | Nothing else                                                                     | This computer only, while Tupa runs         |
| Cloudflare           | Everyday use, also on a phone              | Their own Cloudflare account with a payment method. Usually within its free plan | Anywhere, at a public address with sign-in  |
| AWS (new)            | People who already use AWS                 | Their own AWS account and a hostname they own. They pay AWS about $8 a month     | Anywhere, at a public address with sign-in  |
| NAS or home computer | Keeping everything at home, always running | Docker with Compose v2, and Tailscale or similar for a phone                     | That machine, until remote access is set up |

Then ask only what that place needs:

- **Cloudflare:** a name for the start of the address, such as `tupa` in `tupa.example.workers.dev`. The installer finds the rest. Passkeys work only at the address where they were made, so choose a name to keep.
- **Cloudflare, one more question:** "May Tupa use a small model at Cloudflare, so that you can ask about your trips and records, and fill in forms with a sentence such as 'dinner in Kyoto on day two'?" Say that a question goes to the model together with the records it needs, and a sentence together with what the form needs to know, such as the days and people of the trip. It runs in their own Cloudflare account, inside its free daily allowance, and Tupa stops before that is used up. It answers everyone on the server who has not entered a key of their own, once they agree to it on their first question. Without it, each person needs a key for the assistant, and simple rules read the sentence. Suggest yes.
- **AWS:** the region closest to them, and a hostname they own, such as `tupa.example.com`, whose DNS records they can change. Passkeys work only at that address. If they have no domain, suggest another place. Say that this way is new and has not run in a real AWS account yet.
- **NAS:** how you reach it, such as SSH, and whether they want to use it away from home.

If they expect more than 10 GB of photos and files, or do not want to enable R2, say that the files can live at Backblaze B2 instead, which costs about a third as much for large libraries. If they choose it, ask how many GB Tupa may keep there at most, tell them what that costs a month, and follow `docs/operate/file-stores.md` before step 3. Do not raise it otherwise.

Ask nothing else about AI. Tupa works without it, and each person can choose a model of their own later in the settings.

If Tupa already runs there, do not install it again. Go to [If Tupa is already installed](#if-tupa-is-already-installed).

## 2. Get the source

You need Git, Node.js 24.11 or later and pnpm 12.30.1. For a NAS, Docker replaces Node.js and pnpm. Check with `git --version`, `node --version` and `pnpm --version`. If something is missing or too old, say what you would install and ask. Take Node.js from <https://nodejs.org> or from the version manager they already use, so that their other projects keep the version they need. Then `npm install --global pnpm@12.30.1` installs pnpm.

Choose a folder that stays, such as `~/tupa`. It will hold the data of a local installation, or the only copy of the keys of a Cloudflare one.

```sh
git clone https://github.com/Zhangdroid/tupa.git ~/tupa
cd ~/tupa
```

On Windows, these commands and the ones below work in Git Bash. In PowerShell, write `"$HOME\tupa"` instead of `~/tupa`, and `npm.cmd` and `pnpm.cmd` instead of `npm` and `pnpm`, because Windows blocks the scripts behind the short names. Set a variable on a line of its own, such as `$env:PORT = '8788'`.

The repository is public, so this needs no account. If it fails, tell the person what GitHub answered and stop. Do not look for another copy.

Run every command below in this folder. If it has a `docs/operate/agent-setup.md` that differs from this page, follow that one.

## 3. Show the plan

These commands change nothing. They print what would happen and what the place requires. They do not look for missing programs.

```sh
node scripts/start.mjs local --plan --json
node scripts/start.mjs nas --plan --json
node scripts/start.mjs cloudflare --worker NAME --plan --json
node scripts/start.mjs aws --region REGION --address HOSTNAME --plan --json
```

Run the one for their place. Tell the person in a few lines where the data will live, who can reach the server, what will be created, what they must do themselves and what it costs. Tupa itself is free and open source, so say to whom any money goes. For Cloudflare the plan leaves the middle of the address open until they have signed in. The plan names the cost, and <https://tupa.one/docs/cost> explains it. For Cloudflare, say that it asks for a payment method to turn on file storage (R2), although the first 10 GB are free, and that a budget alert there only informs and stops nothing. For AWS, read "What it costs" in `docs/operate/aws.md` and check the pages it links, above all the end of the free plan for a new account. Wait for a yes.

## 4. Install

### This computer

The command keeps running, so start it in the background and write its output to a file.

```sh
nohup node scripts/start.mjs local --apply > tupa.log 2>&1 &
echo $! > tupa.pid
```

In PowerShell on Windows:

```powershell
(Start-Process node 'scripts/start.mjs local --apply' -WindowStyle Hidden -PassThru -RedirectStandardOutput tupa.log -RedirectStandardError tupa-errors.log).Id | Set-Content tupa.pid
```

It is ready when `tupa.log` says "Verified Tupa". That takes from a few seconds to a few minutes. Records and files are in `.tupa-cloud` inside the folder. If port 8787 is taken, set `PORT` to another one for this and all later commands.

`kill "$(cat tupa.pid)"` stops it, and in PowerShell `Stop-Process -Id (Get-Content tupa.pid)`. On Windows both end it abruptly. That loses nothing, but before a backup start it once in a window and stop it with Ctrl+C. It does not start by itself after a restart of the computer. The person can start it from the folder with `node scripts/start.mjs local --apply` and stop it with Ctrl+C.

### Cloudflare

1. Ask the person to open <https://dash.cloudflare.com/?to=/:account/r2/overview>, create an account if they have none, and turn on R2. Only they can do it, because Cloudflare asks for a payment method there. If they have used R2 before, skip this: `pnpm exec wrangler r2 bucket list` in step 3 shows whether it is on.
2. Run `pnpm install --frozen-lockfile`. A note about packages awaiting approval is normal. Approve nothing.
3. Run `pnpm exec wrangler login`. It opens a browser, where the person signs in and allows access. If they have several accounts, ask which one and set `CLOUDFLARE_ACCOUNT_ID`. Then `pnpm exec wrangler r2 bucket list` must work without an error.
4. Install. The variable at the front turns on the small model. Leave it out if they said no.

   ```sh
   TUPA_CLOUDFLARE_AI=on node scripts/start.mjs cloudflare --worker NAME --apply
   ```

   It takes about five minutes and says what it is doing. Let it run for at least ten. Warnings about the size of a file are normal. At the end it watches the new database for two minutes, and prints the setup link.

5. Ask the person to keep a private copy of `server/.wrangler/install-secrets.json`, for example in a password manager. Do not open or print it. Without it, existing passwords stop working if the server must be rebuilt.

If it stops partway, some resources may already exist. Read the error, look at what is there with the person, and do not run it again under the same name.

### AWS

1. Check `aws --version`. It must be 2.32 or later. If it is missing, ask before you install it from <https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html>.
2. Run `aws login`. It opens a browser, where the person signs in. Never ask for an access key.
3. Run the installation. It creates the machine, and the monthly price starts.

   ```sh
   node scripts/start.mjs aws --region REGION --address HOSTNAME --apply
   ```

4. The first run ends with the IP address of the machine. Ask the person to add an A record for the hostname with that address, where they manage their domain. Then run the same command again. It takes a few minutes.

If it stops, read the message and run the same command again. It continues where it stopped and does not create a second machine.

### NAS or home computer

Work on the machine that runs Docker, also for step 2.

```sh
docker compose up -d --build --wait
```

It starts again by itself with Docker. Keep the `cloud-data` volume, because everything is in it. For use away from home, follow "Owner access" in `docs/operate/cloud-nas.md` before you hand over the link, because passkeys belong to one address.

## 5. Check

```sh
node scripts/start.mjs local --check
node scripts/start.mjs nas --check
node scripts/start.mjs cloudflare --worker NAME --check
node scripts/start.mjs aws --region REGION --address HOSTNAME --check
```

Run the one for their place. It passes when the server answers and refuses to show records to a stranger. On a NAS without Node.js, `curl -s http://localhost:8787/health` must name the service `tupa-cloud`, and `curl -s -o /dev/null -w '%{http_code}' http://localhost:8787/v1/records` must print 401.

## 6. Hand over the link

The installation prints a link to the setup page at its end. On a local installation it is in `tupa.log`. Docker prints none, so make one there, and also when a link has expired:

| Place                | Command                                                  |
| -------------------- | -------------------------------------------------------- |
| This computer        | `node scripts/setup.mjs --link`                          |
| Cloudflare           | `node scripts/setup.mjs --worker --link`                 |
| AWS                  | `node scripts/setup.mjs --aws --link`                    |
| NAS or home computer | `docker compose exec cloud node setup.mjs --here --link` |

Give the link to the person and to nobody else, because whoever opens it first can become the owner. It works for ten minutes. Add `--day` if they may be away, and it works for a day. You can make a new one until the first account exists. Do not open it yourself. Without `--link` the command asks for an email and a password: leave that to the person.

If they do not want the link in this chat, give them the command to run in their own terminal.

## 7. Finish

Tell the person:

- the address of their server, and where the data and this folder are
- how to start and stop it, for a local installation
- that the start page lists the apps, and that the settings hold passkeys, recovery codes and the choice of an AI
- how to use it on a phone: choose Show code on the start page, point the phone's camera at it and open the link. It works in any phone's browser that can reach the server, so not with an installation on this computer. On an iPhone, Trip from the App Store reads the same code with Scan a code
- what it costs a month, and what would raise that
- what you could not check

Offer to help with backups next. `docs/operate/recovery.md` covers a computer or NAS.

## If Tupa is already installed

Find its folder and address, and run the check from step 5. Never run the installation again, replace the database or change the secrets. To update it, make a backup first and follow "Existing installations" in `docs/operate/setup.md`. On AWS, follow "Update" in `docs/operate/aws.md`, which uses the installation command.
