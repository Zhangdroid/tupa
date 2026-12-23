---
name: 安装 Tupa
title: 几分钟， | *住进来*
lead: 可以交给*你的 AI*，也可以自己动手。每种方式运行的都是*同一个 Tupa*。
about: 装在电脑、NAS 或 Cloudflare 上
---

## 选一个地方 {#where}

![Tupa 可以装在自己的电脑、家里的 NAS 或 Cloudflare 上](draw:places)

以后可以搬家。三个地方运行的都是同一个 Tupa。想先看看，可以[先试试演示](https://demo.tupa.one)。

## 让 AI 来安装 {#ai}

把这句话交给能操作你电脑的 AI，比如 Claude Code 或 Codex：

```text
帮我安装 Tupa，按 https://tupa.one/setup.md 的说明来做
```

接下来大概是这样：

![一段对话：助手问 Tupa 住在哪里，给出计划，等你同意，最后交给你一个链接](draw:talk)

密码和密钥不要发在聊天里。

## 创建第一个账号 {#account}

![新服务器的第一个页面，填名字和邮箱](beside:setup)

打开链接，[创建你的账号](docs:first-steps)。谁先打开，谁就是服务器的主人，所以不要发给别人。链接十分钟内有效。

自己动手安装的话，另开一个终端，在同一个文件夹里生成链接：

```sh
node scripts/setup.mjs --link
```

用 Docker 时加上 `--nas`，用 Cloudflare 时加上 `--worker`。NAS 没有接屏幕的话，请看[这份指南](repo:docs/operate/setup.md#nas-or-docker)。

## 装在电脑上 {#computer}

需要 Git、[Node.js](https://nodejs.org) 24.11 或更新的版本，以及 pnpm 12.30.1。Mac 和 Linux 都可以。

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

不要关掉这个终端窗口，然后打开 `http://localhost:8787`。

- **停止**：按 Ctrl+C。再运行最后一条命令就能重新启动。
- **你的数据**：都在 `.tupa-cloud` 文件夹里。

## 装在 NAS 或家用服务器上 {#nas}

需要带 Compose 的 Docker。在 Tupa 的文件夹里运行：

```sh
docker compose up -d --build --wait
```

- **停止**：运行 `docker compose down`。千万不要加 `-v`，那会删掉你的数据。
- **机器重启后**，它会自己启动。
- **你的数据**：都在 Docker 卷 `cloud-data` 里。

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

## 从外面连接 {#outside}

家里的服务器只接受本机的连接。想在手机上用，或者连接 Claude 和 ChatGPT，它需要一个 HTTPS 地址。

![手机通过 Tailscale 连到家里的服务器。Claude 和 ChatGPT 需要公开的地址，比如 Cloudflare 的](draw:outside)

- **只给自己的设备用**：[Tailscale](https://tailscale.com) 会给服务器一个私有的 HTTPS 地址，命令写在 [NAS 指南](repo:docs/operate/cloud-nas.md)里。
- **给 Claude 和 ChatGPT 用**：地址必须是公开的，因为它们从自己的服务器连过来。用 Cloudflare 最简单。
- **不要**在路由器上开放端口。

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
