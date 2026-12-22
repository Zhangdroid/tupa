---
name: 备份、更新和搬家
short: 备份和更新
title: 存得*安全*， | 用得*新*
lead: 没有别人替你保存。所以请做*一份备份*，*试一次*恢复，然后放心更新。
thing: nas
about: 备份、新版本，以及换一台服务器
---

## 两种副本 {#kinds}

![一个人把全部内容存成 ZIP 文件，整台服务器备份到另一块硬盘](draw:copies)

自己的副本在设置的**你的数据**里保存。服务器的备份用下面的命令来做。

两种都没有加密。请放到另一块硬盘或另一个地方，并且多留几份。

## 备份电脑上的 Tupa {#computer}

先按 Ctrl+C 停止 Tupa，然后指定一个还不存在的文件夹：

```sh
node scripts/ops/recovery.mjs backup .tupa-cloud /Volumes/Backup/tupa-1
node scripts/ops/recovery.mjs verify /Volumes/Backup/tupa-1
```

恢复时，先还原到一个新文件夹，再用这个文件夹启动 Tupa：

```sh
node scripts/ops/recovery.mjs restore /Volumes/Backup/tupa-1 "$HOME/tupa-restored"
TUPA_DATA="$HOME/tupa-restored" node scripts/start.mjs local --apply
```

趁还用不到的时候，先试一次。

## 备份 NAS {#nas}

全部内容都在 Docker 卷 `cloud-data` 里。用 `docker compose stop` 停止 Tupa，用 NAS 自带的备份程序复制这个卷，再用 `docker compose start` 启动。运行时不要复制，否则副本可能是坏的。

## 备份 Cloudflare {#cloudflare}

记录在 D1 数据库里，文件在 R2 存储桶里。[恢复指南](repo:docs/operate/recovery.md)写了怎么把两者合成一份备份，这份备份在电脑上也能启动。请把 `server/.wrangler/install-secrets.json` 和它放在一起，否则密码都会失效。

## 更新 {#update}

先做备份，然后在 Tupa 的文件夹里取得新版本：

```sh
git pull
```

- **装在电脑上**：照常运行 `node scripts/start.mjs local --apply`，它会自动把记录升级到新版本。如果 `.env` 里的 `TUPA_BACKUP_DIR` 指向一个已有的文件夹，它会先做一份备份。
- **装在 NAS 上**：运行 `docker compose up -d --build --wait`。
- **装在 Cloudflare 上**：在当初安装的那个文件夹里运行：

```sh
pnpm install --frozen-lockfile
pnpm build:web
pnpm exec wrangler d1 migrations apply DB --remote --config server/wrangler.generated.json
pnpm exec wrangler deploy --config server/wrangler.generated.json --keep-vars --strict
```

旧版本可能读不了新版本写入的内容。要退回去，请用更新之前的备份。

## 搬到别的地方 {#move}

![全部内容打成一个 ZIP，从旧的地方放进新的地方](draw:move)

在新地方装好 Tupa，创建账号。解压你的 ZIP 文件，`zones` 里的每个文件夹都是你数据的一部分。[归档指南](repo:docs/operate/cloud-archive.md)写了怎么检查，再一个一个导入。

账号、邀请和已连接的助手不会跟着搬。通行密钥属于旧地址，请重新创建。
