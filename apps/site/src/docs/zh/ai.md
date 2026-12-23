---
name: Claude 和 ChatGPT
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

![你自己的服务器问你允许 Claude 做什么，每类数据都有读取的勾选框，Trip 还有编辑的](beside:connect)

每一类数据占一行。一开始什么都没勾，勾上的才是允许的。

- **读取**和**编辑**分开选。目前助手只能编辑 Trip。
- 最上面的**全部**可以一次勾上或取消一整列。
- **有效期**可以是 30 天、90 天、一年，或者一直有效。

请看清楚权限会交给哪个地址。名称由助手自己填写，没有经过验证。

## 怎么问它 {#prompts}

新开一个聊天，直接说出 Tupa 的名字，在 Claude 和 ChatGPT 里都可以：

> 把刚才聊好的圣迭戈行程放进 Tupa。

> 我们在京都住哪里，几点能入住？

> 晚饭 12,000 日元，我替四个人付的，加到日本行程里。

在 ChatGPT 里也可以输入 @，再从弹出的列表里选中 Tupa。只打出名字而没有选中是没有用的，而且选一次只对这一条消息有效。列表里没有 Tupa，或者选了没反应，就直接说“用 Tupa 帮我……”。

Tupa 要求助手先列出内容、问过你再保存，但你的服务器没办法确认它有没有问。它一次保存的内容可以一次全部撤销，告诉它撤销就行。

## 修改或断开 {#end}

![设置里已连接的助手，标出了修改和按住断开](beside:connected)

在设置里打开**已连接的助手**。点**修改**可以多给或收回一些权限，不用重新连接。长按**按住断开**，立刻生效。助手之前读过的内容还在它的聊天记录里，请在那边删除。

## 其他助手 {#others}

Claude Code 和其他支持 MCP 的程序可以用同一个地址。[MCP 指南](repo:docs/memory/cloud-mcp.md)里有全部工具和登录方式。
