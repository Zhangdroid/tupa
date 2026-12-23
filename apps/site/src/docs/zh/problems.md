---
name: 解决问题
title: 有什么 | *不对劲？*
lead: 从*你看到的现象*找起，多数问题只有*一个原因*。
about: 常见问题和解决办法
---

## 服务器在运行吗？ {#running}

在服务器地址后面加上 `/health` 打开，比如 `http://localhost:8787/health`。没有回应的话，重新启动 Tupa。也可以让它自己检查：

```sh
node scripts/start.mjs local --check
```

还是找不到原因的话，下面的命令会输出一份不含个人内容的报告，可以交给 AI 看：

```sh
node scripts/tupa.mjs doctor --agent --origin http://localhost:8787
```

## 设置链接过期了 {#link}

在 Tupa 的文件夹里重新生成一个，按你安装的地方选一行：

| 地方             | 命令                                                     |
| ---------------- | -------------------------------------------------------- |
| 电脑             | `node scripts/setup.mjs --link`                          |
| 用 Docker 的 NAS | `docker compose exec cloud node setup.mjs --here --link` |
| Cloudflare       | `node scripts/setup.mjs --worker --link`                 |
| AWS              | `node scripts/setup.mjs --aws --link`                    |

第一个账号创建之前，可以一直生成新链接。之后服务器就有主人了，直接登录就行。

## 手机连不上服务器 {#phone}

![手机上的 localhost 是手机自己，要一个真正的地址才能找到服务器](draw:localhost)

`localhost` 永远指设备自己，所以手机会在手机上找服务器。请给服务器[一个在外面也能用的地址](docs:install#outside)，再从那个地址扫一次新的二维码。

## 登录不了 {#sign-in}

- **没有出现通行密钥**：它只在创建时的地址有效。请打开那个地址，或者点**通行密钥丢了？**，用恢复码登录。
- **忘了密码**：用通行密钥或恢复码登录，再到设置里改密码。Tupa 不能用邮件重置密码。
- **尝试次数太多**：等 15 分钟。

如果通行密钥、恢复码和已登录的设备都没有，就没有人能打开这个账号。还没有恢复码的话，现在就去设置里生成。

## 改动没有同步 {#sync}

每个应用的设置里都写着当前状态。显示离线时，改动还保存在这台设备上。在显示已同步之前，不要清除网站数据，也不要退出登录。

## Claude 或 ChatGPT 连不上 {#ai}

- 地址必须是公开的，以 `https://` 开头，以 `/mcp` 结尾。
- 用来批准的页面必须已经开启，请看[需要什么](docs:ai#need)。
- 连接可能到了你选的期限，自动结束了。重新连接一次就好。
- 已经连上，但用 @ 叫不出来时，新开一个聊天，[直接说出 Tupa 的名字](docs:ai#prompts)。

## 行程没有照片 {#photo}

![没有照片的行程，背后是插画](beside:trip-drawn)

照片需要在服务器上设置 [Unsplash 密钥](docs:install#extras)。没有密钥时，Trip 会显示插画。

## 其他问题 {#else}

请写信给[支持](page:support)，说明服务器装在哪里、你做了什么、看到了什么。不要附上密码、密钥和能登录的链接。
