---
name: 安装 Tupa
title: 几分钟， | *住进来*
lead: 可以交给*你的 AI*，也可以自己动手。每种方式运行的都是*同一个 Tupa*。
about: 装在电脑、NAS 或 Cloudflare 上
---

## 选一个地方 {#where}

![Tupa 可以装在自己的电脑、家里的 NAS 或 Cloudflare 上](draw:places)

以后可以搬家。三个地方运行的都是同一个 Tupa，对大多数人来说[几乎不花钱](docs:cost)。想先看看，可以[先试试演示](https://demo.tupa.one)。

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

自己动手安装的话，链接就在安装输出的最后。用 Docker 安装，或者十分钟已经过了，可以[重新生成一个](docs:problems#link)。

## 装在电脑上 {#computer}

需要 Git、[Node.js](https://nodejs.org) 24.11 或更新的版本，以及 pnpm 12.30.1。Mac、Windows 和 Linux 都可以。在 Windows 上请用“命令提示符”，因为 PowerShell 可能不让 `npm` 运行。

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/Zhangdroid/tupa.git
cd tupa
node scripts/start.mjs local --apply
```

等一两分钟，它会输出创建账号的链接。不要关掉这个终端窗口。以后 Tupa 就在 `http://localhost:8787`。

- **停止**：按 Ctrl+C。再运行最后一条命令就能重新启动。
- **你的数据**：都在 `.tupa-cloud` 文件夹里。

## 装在 NAS 或家用服务器上 {#nas}

需要带 Compose 的 Docker。在 Tupa 的文件夹里运行：

```sh
docker compose up -d --build --wait
docker compose exec cloud node setup.mjs --here --link
```

第二行会输出创建账号的链接。想在手机上也能用的话，请先[定好地址](#outside)，再打开链接。

- **停止**：运行 `docker compose down`。千万不要加 `-v`，那会删掉你的数据。
- **机器重启后**，它会自己启动。
- **你的数据**：都在 Docker 卷 `cloud-data` 里。

## 装在 Cloudflare 上 {#cloudflare}

需要一个 [Cloudflare 账号](https://dash.cloudflare.com/sign-up)，还有[装在电脑上](#computer)提到的那些工具。

1. **开启 R2**：在 Cloudflare 控制台里操作，它用来存文件。Cloudflare 会要求填写付款方式，不过前 10 GB [是免费的](docs:cost#cloudflare)。
2. **下载 Tupa**：运行[装在电脑上](#computer)的前三条命令。
3. **登录并安装**：第三行只显示计划，最后一行才会真正安装，大约要五分钟。

```sh
pnpm install --frozen-lockfile
pnpm exec wrangler login
node scripts/start.mjs cloudflare --worker tupa --plan
node scripts/start.mjs cloudflare --worker tupa --apply
```

`tupa` 会成为地址的开头，比如 `tupa.example.workers.dev`，请取一个打算一直用的名字。装完后，最后会输出创建账号的链接。

装好以后，请私下保存一份 `server/.wrangler/install-secrets.json`。没有它，搬家或修复之后就没人能用密码登录了。

## 装在 AWS 上 {#aws}

这种方式刚做好，还没有在真实的 AWS 账号里跑过。它会租一台小机器，[每月价格固定](docs:cost#aws)，另外需要一个你自己的域名。步骤写在 [AWS 指南](repo:docs/operate/aws.md)里。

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
