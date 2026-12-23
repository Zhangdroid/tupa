---
name: 连接 Claude 或 ChatGPT
short: Claude 和 ChatGPT
title: 你的 AI， | 只拿*你给的钥匙*
lead: 让 *Claude 或 ChatGPT* 读取你选的内容，并在你同意后写进 *Trip*。
thing: padlock
about: 让你的助手读取内容，写进 Trip
---

## 需要什么 {#need}

![Claude 或 ChatGPT 来敲门，由你决定，它只能拿到你允许的那部分数据](draw:ask)

- 服务器要有[公开的 HTTPS 地址](docs:install#outside)。Claude 和 ChatGPT 从自己的服务器连过来，连不上只在家里的机器。
- 用来批准它们的页面。用这两项设置开启一次就好，地址换成你服务器的：

```sh
TUPA_ORIGIN=https://tupa.example.com
TUPA_CONNECT_PAGE=https://tupa.example.com/connect
```

装在电脑或 NAS 上时，写进 `.env` 文件，重启后生效。如果按[我们的步骤](docs:install#cloudflare)装在 Cloudflare 上，它已经开着了。

## 连接 Claude {#claude}

![服务器的地址，下面是复制按钮](beside:home-address)

1. 在 claude.ai 或桌面应用里打开 Customize，再打开 Connectors。
2. 选择 Add custom connector。
3. 名称填 Tupa，地址填你的服务器地址，末尾加上 `/mcp`，比如 `https://tupa.example.com/mcp`。在服务器首页点**显示地址**就能复制。
4. 选择 Connect。你自己的服务器会打开，问你允许 Claude 做什么。

## 连接 ChatGPT {#chatgpt}

1. 在 chatgpt.com 打开 Plugins，点 +，选择 Add custom MCP server。
2. 填入同样的地址，末尾是 `/mcp`。
3. 接着会来到你自己的服务器，选择允许 ChatGPT 做什么。

ChatGPT 只在网页版提供这个功能，而且不是每种套餐都有。

## 选择它能做什么 {#choose}

![你自己的服务器问你允许 Claude 做什么，亮着的窗是它能看的，标出了 Trip](beside:connect)

每一类数据是一扇窗。一开始全是暗的，亮着的才对助手打开。

- **在 Trip 里**，可以不使用、读取或编辑。
- **在 Trip 以外**，只能读取：可以是全部，也可以只选日程、笔记或人物等几类。点一扇窗就打开，再点就关上。
- **有效期**可以是 30 天、90 天、一年，或者一直有效。

请看清楚权限会交给哪个地址。名称由助手自己填写，没有经过验证。

## 可以这样说 {#prompts}

> 把刚才聊好的圣迭戈行程放进 Tupa。

> 我们在京都住哪里，几点能入住？

> 晚饭 12,000 日元，我替四个人付的，加到日本行程里。

Tupa 要求助手先列出内容、问过你再保存，但你的服务器没办法确认它有没有问。它一次保存的内容可以一次全部撤销，告诉它撤销就行。

## 断开 {#end}

![设置里已连接的助手，标出了按住断开](beside:connected)

在设置里打开**已连接的助手**，长按**按住断开**，立刻生效。助手之前读过的内容还在它的聊天记录里，请在那边删除。

## 其他助手 {#others}

Claude Code 和其他支持 MCP 的程序可以用同一个地址。[MCP 指南](repo:docs/memory/cloud-mcp.md)里有全部工具和登录方式。
