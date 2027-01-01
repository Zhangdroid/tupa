---
name: 要花多少钱
title: 多数时候， | *不用花钱*
lead: Tupa 本身*免费*，要付的只是*它住的地方*。
thing: cloud
about: Tupa 免费，它住的地方可能收多少
---

## 先看结论 {#overview}

**Tupa 免费、开源**，没有付费版，下面的钱也都不是付给我们的，而是它住的地方可能要收的：

| 装在哪里             | 每月        | 付给谁                      |
| -------------------- | ----------- | --------------------------- |
| 本来就开着的电脑     | 0 美元      | 不用付                      |
| Cloudflare           | 0 美元      | 不超出它的免费套餐就不用付  |
| 一直开着的 Mac mini  | 约 0.5 美元 | 电力公司                    |
| 一直开着的两盘位 NAS | 约 2 美元   | 电力公司                    |
| AWS（尚未实测）      | 约 8 美元   | AWS，租一台小机器和每日备份 |

以上是 2026 年 12 月 22 日的美国价格。

## Cloudflare {#cloudflare}

免费套餐够一个人或一家人用。下面是免费额度，以及我们用 Tupa 实测能装下多少：

| 免费额度         | 大约够用               |
| ---------------- | ---------------------- |
| 10 GB 文件       | 3000 张照片，每张 3 MB |
| 500 MB 记录      | 7 万条笔记或预订       |
| 每天改动 10 万行 | 每天新存 2000 张照片   |
| 每天 10 万次请求 | 一家人的日常使用       |

- **需要付款方式**：存文件的 R2 要先填付款方式才能开启，不花钱也要填。
- **文件不会产生费用**：存到 9 GB 时 Tupa 就不再收新文件，还没到 Cloudflare 收费的线。如果你的 R2 还有别的用途，两边会合在一起算。
- **请求次数离上限很远**：Tupa 自己每天用 1440 次，每分钟一次，让搜索跟上新内容。我们在网页上实测，打开一次 Trip 要 11 次，看一个行程 4 次，添加一样东西 5 次，页面开着一小时约 180 次。一天打开十次、添加十样、看一小时，合起来约 380 次。手机应用打开时会问得更勤一些。
- **到了每天的上限**：不会扣钱。Tupa 会报错，等到 UTC 零点恢复。
- **有可能变成每月 5 美元**：免费套餐给每次请求的计算时间很少，Tupa 有时会超出。我们测试时 Cloudflare 都放行了。如果以后不放行，就需要它的付费套餐。

可以设一个[预算提醒](https://developers.cloudflare.com/billing/manage/budget-alerts/)，账单变多时会收到邮件。它只提醒，不会停掉服务。

## 装在家里 {#own-machine}

用自己的电脑或 NAS，存多少都只花电费。Mac mini 空闲时约 4 瓦，两盘位 NAS 约 17 瓦，电价按每度 18.6 美分算。让手机连回家用的 [Tailscale](https://tailscale.com/pricing)，六个人以内免费。

最好再准备一块硬盘放[备份](docs:backup)。

## AWS {#aws}

带 40 GB 空间的机器每月 7 美元，每日备份大约再加 1 美元。没有域名的话要另外买。新用户头几个月有赠送的额度，用之前请先看清[它怎么结束](repo:docs/operate/aws.md#what-it-costs)。

## 可能另外花钱的 {#extra}

- **自己的 AI 密钥**：每次提问由提供 AI 的公司收费。用你已有的 Claude 或 ChatGPT 套餐来连接，不会多花钱。
- **自己的域名**：一般每年 10 美元左右。Cloudflare 会送一个免费地址，所以不是必需的。

## 目前能存多少 {#limits}

- **装在自己的机器上**：硬盘有多大就能存多少，只留出最后 2 GB。
- **装在 Cloudflare 上**：所有人加起来最多 9 GB 文件。放行程、票据和收据足够，放不下你的全部照片。想存全部照片，可以装在家里，或者把文件放到 [Backblaze](repo:docs/operate/file-stores.md)：50 GB 每月 0.28 美元，200 GB 1.32 美元，1 TB 约 7 美元。这种方式也刚做好，要在安装之前选定。
- **你邀请的人**：每人 200 MB。

## 价格来源 {#sources}

价格会变，决定之前请看官网：Cloudflare 的 [Workers](https://developers.cloudflare.com/workers/platform/pricing/)、[D1](https://developers.cloudflare.com/d1/platform/pricing/) 和 [R2](https://developers.cloudflare.com/r2/pricing/)，AWS 的 [Lightsail](https://aws.amazon.com/lightsail/pricing/)，以及 Backblaze 的 [B2](https://www.backblaze.com/cloud-storage/pricing)。
