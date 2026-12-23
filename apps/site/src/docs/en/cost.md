---
name: What it costs
title: Most months, | *nothing*
lead: Tupa itself is *free*. You pay only for *the place* where it lives.
thing: cloud
about: What each place costs a month
---

## At a glance {#overview}

| Place                         | A month     | What you pay for                     |
| ----------------------------- | ----------- | ------------------------------------ |
| A computer that is on anyway  | $0          | Nothing                              |
| Cloudflare                    | $0          | Nothing                              |
| Mac mini, always on           | About $0.50 | Electricity                          |
| NAS with two disks, always on | About $2    | Electricity                          |
| AWS                           | About $8    | A small machine and its daily copies |

There is no paid version of Tupa. The prices are those of the United States on December 22, 2026.

## Cloudflare {#cloudflare}

The free plan fits a person or a family. This is what it allows, and what we measured with Tupa:

| Free allowance             | Enough for                     |
| -------------------------- | ------------------------------ |
| 10 GB of files             | About 3,000 photos of 3 MB     |
| 500 MB of records          | About 70,000 notes or bookings |
| 100,000 changed rows a day | About 2,000 new photos a day   |
| 100,000 requests a day     | Normal use by a whole family   |

- **A payment method is needed** to turn on R2, the part that keeps files, also when you pay nothing.
- **Files stay free.** Tupa stops taking files at 9 GB, before Cloudflare charges for them. If you use R2 for something else too, both count together.
- **At the daily limits** nothing is charged. Tupa answers with errors until midnight UTC and then goes on.
- **It may become $5 a month.** The free plan allows little computing time for each request, and Tupa sometimes takes more. In our tests Cloudflare let that pass. If it stops doing so, you need its paid plan.

A [budget alert](https://developers.cloudflare.com/billing/manage/budget-alerts/) sends you an email when the bill grows. It does not stop anything.

## At home {#own-machine}

Your own computer or NAS costs only its electricity, however much you keep. A Mac mini at rest uses about 4 watts and a NAS with two disks about 17, at 18.6 cents per kWh. [Tailscale](https://tailscale.com/pricing), which lets your phone reach it, is free for up to six people.

Think of a second disk for [your copies](docs:backup).

## AWS {#aws}

The machine is $7 a month with 40 GB, and the daily copies add up to about a dollar. The hostname costs extra if you have none. New customers get credit for the first months. Read [how that ends](repo:docs/operate/aws.md#what-it-costs) before you rely on it.

## What can cost extra {#extra}

- **Your own AI key.** The company behind it charges for each question. Claude or ChatGPT with the plan you already have costs nothing more.
- **A domain of your own**, usually about $10 a year. Cloudflare gives you a free address, so you don’t need one there.

## What fits today {#limits}

- **On your own machine**, you can fill the disk except for the last 2 GB.
- **On Cloudflare**, everybody together can keep 9 GB of files. That is enough for trips, tickets and receipts, but not for all your photos. For those, choose a machine at home, or let Cloudflare keep the files [at Backblaze](repo:docs/operate/file-stores.md): $0.28 a month for 50 GB, $1.32 for 200 GB and about $7 for 1 TB. That way is new too, and you choose it before you install.
- **People you invite** get 200 MB each.

## The sources {#sources}

Prices change, so look here before you decide: [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) and [R2](https://developers.cloudflare.com/r2/pricing/) of Cloudflare, [Lightsail](https://aws.amazon.com/lightsail/pricing/) of AWS, and [B2](https://www.backblaze.com/cloud-storage/pricing) of Backblaze.
