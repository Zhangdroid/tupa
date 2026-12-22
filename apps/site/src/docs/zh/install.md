---
name: 安装 Tupa
title: 几分钟， | *住进来*
lead: 可以交给*你的 AI*，也可以自己动手。每种方式运行的都是*同一个 Tupa*。
about: 装在电脑、NAS 或 Cloudflare 上
---

## 选一个地方 {#where}

| 地方             | 适合                                  | 谁能连上                         |
| ---------------- | ------------------------------------- | -------------------------------- |
| 自己的电脑       | 先试一试，或者一台一直开着的 Mac mini | 只有这台电脑，除非你另外设置     |
| NAS 或家用服务器 | 长期使用，机器是你自己的              | 只有这台机器，除非你另外设置     |
| Cloudflare       | 不想管机器，在外面也想用手机连        | 登录页谁都能打开，但只有你能登录 |

以后可以搬家。想在手机上用，或者想连接 Claude 和 ChatGPT，服务器需要一个 HTTPS 地址。Cloudflare 自带地址，另外两种请看[从外面连接](#outside)。

## 让 AI 来安装 {#ai}

把这句话交给能操作你电脑的 AI，比如 Claude Code 或 Codex：

```text
帮我安装 Tupa，按 https://tupa.one/setup.md 的说明来做
```

它会问你 Tupa 住在哪里，先给你看计划，等你同意再动手。最后你会拿到一个链接，用来创建账号。

密码和密钥不要发在聊天里，第一个账号也请自己创建。

## 装在电脑上 {#computer}

需要 Git、[Node.js](https://nodejs.org) 24.11 或更新的版本，以及 pnpm 12.30.1。Mac 和 Linux 都可以。

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

不要关掉这个终端窗口。Tupa 会在 `http://localhost:8787` 运行，按 Ctrl+C 停止，再运行最后一条命令就能重新启动。记录和文件都在 `.tupa-cloud` 文件夹里。

## 装在 NAS 或家用服务器上 {#nas}

需要带 Compose 的 Docker。在 Tupa 的文件夹里运行：

```sh
docker compose up -d --build --wait
```

机器重启后，它会自己启动。记录和文件都在 Docker 卷 `cloud-data` 里。`docker compose down` 会停止 Tupa，数据还在。千万不要加 `-v`，那会把数据一起删掉。

## 装在 Cloudflare 上 {#cloudflare}

需要一个 Cloudflare 账号，设好 workers.dev 子域名并开启 R2，还需要[装在电脑上](#computer)提到的那些工具。用量超过免费额度时，Cloudflare 可能会收费。

把最后两行换成你自己的子域名，再取一个没用过的名字。其中第一行只显示计划，第二行才会真正安装。

```sh
pnpm install --frozen-lockfile
pnpm exec wrangler login
node scripts/start.mjs cloudflare --worker tupa.YOURS.workers.dev --plan
TUPA_CONNECT_PAGE=https://tupa.YOURS.workers.dev/connect node scripts/start.mjs cloudflare --worker tupa.YOURS.workers.dev --apply
```

最前面的设置让你以后可以连接 Claude 或 ChatGPT。你同意之前，不会连接任何东西。

装好以后，请私下保存一份 `server/.wrangler/install-secrets.json`。没有它，搬家或修复之后就没人能用密码登录了。

## 创建第一个账号 {#account}

另开一个终端，在同一个文件夹里生成设置链接：

```sh
node scripts/setup.mjs --link
```

用 Docker 时加上 `--nas`，用 Cloudflare 时加上 `--worker`。打开链接，[创建你的账号](docs:first-steps)。链接十分钟内有效，谁先打开谁就能成为服务器的主人，所以不要发给别人。

如果 NAS 没有接屏幕，请看[没有屏幕的 NAS](repo:docs/operate/setup.md#nas-or-docker)。

## 从外面连接 {#outside}

家里的服务器只接受本机的连接。不要在路由器上开放端口，下面两种方法更安全：

- **只给自己的设备用**：[Tailscale](https://tailscale.com) 会给服务器一个私有的 HTTPS 地址，命令写在 [NAS 指南](repo:docs/operate/cloud-nas.md)里。
- **给 Claude 和 ChatGPT 用**：地址必须是公开的，因为它们从自己的服务器连过来。用 Cloudflare 最简单。

把新地址写进服务器上的 `.env` 文件，格式是 `TUPA_ORIGIN=https://…`，然后重启 Tupa。如果装在电脑上，以后请用 `pnpm cloud:dev` 启动。

请先定好地址，再创建通行密钥。通行密钥只在创建它的那个地址有效。

## 给 Trip 加点料 {#extras}

城市、天气、汇率和景点图片不需要密钥。另外三项可选，需要密钥：

| 内容                                          | 设置                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------- |
| 行程背后的真实照片，来自 Unsplash             | `TUPA_UNSPLASH_KEY`                                                   |
| 在网页上输入时提示酒店和地址，来自 Apple 地图 | `TUPA_APPLE_TEAM_ID`、`TUPA_APPLE_MAPS_KEY_ID`、`TUPA_APPLE_MAPS_KEY` |
| 用航班号查时间和机场，来自 AeroDataBox        | `TUPA_AERODATABOX_KEY`                                                |

装在电脑或 NAS 上时，写进 `.env` 文件，然后重启 Tupa。用 Cloudflare 时，对每一项运行 `pnpm exec wrangler secret put 名称 --config server/wrangler.generated.json`。`.env.example` 列出了所有设置，也写了怎么关掉某个服务。
