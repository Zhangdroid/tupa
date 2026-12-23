# Tupa on AWS

The installer creates one small [Lightsail](https://aws.amazon.com/lightsail/) machine in your AWS account and runs the ordinary Node.js server there. Records and files stay on its disk. The price is fixed, so a busy month costs the same as a quiet one.

**This is new.** It passed on a [stand-in for the machine](#check-the-installer), but nobody has installed it in a real AWS account yet.

## What it costs

US dollars before tax, read from the AWS pages on 2026-12-22. Check them before you install, because prices change.

| Item                                              | A month                    | Source                                                        |
| ------------------------------------------------- | -------------------------- | ------------------------------------------------------------- |
| Machine with 1 GB of memory and 40 GB of disk     | $7                         | [Lightsail prices](https://aws.amazon.com/lightsail/pricing/) |
| Fixed IP address and 2 TB of traffic              | Included                   | Same page                                                     |
| Seven daily snapshots, $0.05 for each GB they use | About $0.20 to $1 at first | Same page. The amount is an estimate and grows with photos    |

The installer reads the price again and creates nothing if the machine costs more than $7. A stopped machine costs the same as a running one. Only deleting it ends the charge.

New AWS customers get $100 of credit, and up to $100 more, which [also pays for Lightsail](https://aws.amazon.com/free/compute/lightsail/). The free plan [ends after six months or when the credit is used](https://aws.amazon.com/free/free-tier-faqs/). AWS then closes the account to you and keeps the data for 90 days. Switch to the paid plan before that, or Tupa stops.

## What you need

- An AWS account and the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) 2.32 or later. Run `aws login`, which [signs in through the browser](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html), so no access key is stored.
- Node.js 24.11 or later, pnpm, `ssh` and `tar` on the computer you install from.
- A hostname whose DNS you can change, such as `tupa.example.com`. HTTPS and passkeys need a name, and passkeys work only at the address where they were made. Without a domain, a free name from a service such as [DuckDNS](https://www.duckdns.org) can work. That was not tested.

## Install

Choose the [region](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html) closest to you. The first command changes nothing.

```sh
node scripts/start.mjs aws --region us-west-2 --address tupa.example.com --plan --json
node scripts/start.mjs aws --region us-west-2 --address tupa.example.com --apply
```

The first `--apply` creates the machine and stops with its IP address. Add an A record for your hostname with that address, then run the same command again. It builds Tupa on your computer, sends it to the machine, gets a certificate from Let's Encrypt and checks the result. If a step fails, running the command again continues. It never creates a second machine for the same folder.

Then make the link for the first account:

```sh
node scripts/setup.mjs --aws --link
```

Settings such as `TUPA_AI` come from `.env` or the shell, as [everywhere else](setup.md#configure-once). They are sent over SSH and kept in `/etc/tupa`, readable by the administrator of the machine only.

## Update

Get the new version of the source and run the `--apply` command again. The server first keeps a checked copy of the data in `/var/backups/tupa` if the database changes. If the new version does not start, the one before it runs again. An update also brings Node.js and Caddy to the versions named in [aws-machine.sh](../../scripts/start/aws-machine.sh). Ubuntu installs its own security updates.

Any checkout can do this, because the machine carries the address it was made for. A setting that is missing on your computer keeps its value on the machine.

## What it sets up

- Tupa answers only on the machine itself. [Caddy](https://caddyserver.com) receives HTTPS and passes it on. It writes no access log.
- Ports 80 and 443 are open. Port 22 opens while the installer or `setup.mjs --aws` works and then admits only the terminal in the AWS console. Sign-in uses keys that AWS issues for a few minutes.
- The machine has the name `tupa` and its address `tupa-address`. The installer stops if a machine with that name was made for something else.

## Restore and remove

The daily snapshots help after a mistake or a broken machine. **Deleting the machine also deletes them.** To go back to one, open the machine in the [Lightsail console](https://lightsail.aws.amazon.com), choose Snapshots, and first [keep the snapshot](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-keeping-automatic-snapshots.html) you want. Create a new machine from it and move the IP address to that one. To let the installer update it, the new machine needs the name `tupa` and the tag `tupa-address` with your hostname. Also keep a [copy outside AWS](cloud-archive.md).

To stop paying, take a copy of your data, then delete the machine, the IP address `tupa-address` and any snapshots you kept. An IP address without a machine costs money.

## Check the installer

`node scripts/verify/aws-install.mjs` installs, updates and rolls back on a stand-in: an Ubuntu container with systemd and SSH, and a small copy of the Lightsail API that the real AWS CLI talks to. It needs Docker and a build, and never contacts AWS. It does not test a real account, DNS or Let's Encrypt.
