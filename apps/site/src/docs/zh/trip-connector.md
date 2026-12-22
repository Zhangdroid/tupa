---
name: Trip 连接器
title: 从聊天里， | *装进你的行程*
lead: 没有自己的服务器，*Claude、ChatGPT 或 Gemini* 也能把行程、预订和收据交给 Trip。你会拿到*一个链接*，看过里面的内容再保存。
thing: suitcase
about: 不用服务器，由 Claude、ChatGPT 或 Gemini 生成链接
---

## 它怎么工作 {#how}

![在聊天里聊好旅行，连接器生成链接，你看过再存进 Trip](draw:connector)

让助手把东西加到 Trip，它会回你一个链接。打开链接，看看里面有什么。你同意之前不会保存。

- **使用 [App Store 里的 Trip](https://apps.apple.com/app/id6849414581)**：链接会在 iPhone 上打开应用。
- **使用自己服务器上的 Trip**：在浏览器里打开链接，填上服务器地址，选择**在我的服务器上打开**。也可以点[加号](docs:trip#say)，把链接粘贴到第一个输入框里。
- **两者都没有**：[这个网站](page:i)会显示链接里的内容。这些内容不会离开你的设备。

如果你有服务器，更好的办法是[直接连接你的助手](docs:ai)，那样它还能读取和修改你的行程。连接器访问不到你的服务器。

## 加到 Claude {#claude}

1. 在 claude.ai 或桌面应用里打开 Customize，再打开 Connectors。
2. 选择 Add custom connector。
3. 名称填 Tupa，地址填 `https://mcp.tupa.one/mcp`，不用开启登录。
4. 在聊天里点 + 菜单，在 Connectors 下打开它。

加好以后，在 Claude 的手机应用里也能用。

## 加到 ChatGPT {#chatgpt}

1. 在 chatgpt.com 打开 Plugins，点 +，选择 Add custom MCP server。
2. 地址填 `https://mcp.tupa.one/mcp`，选择 No authentication。
3. 接受关于自定义服务器的提示，选择 Create as a plugin，然后安装。
4. 在聊天里用 @ 提到它，说出你要做的事。

ChatGPT 只在网页版提供这个功能，而且不是每种套餐都有。

## 加到 Gemini {#gemini}

1. 在 gemini.google.com 打开 Settings，再打开 Connected Apps，选择 Add a custom app。
2. 地址填 `https://mcp.tupa.one/mcp`，点 Next 并按提示操作，不需要登录。
3. 在聊天里输入 @，选择 Tupa。

目前 Google 只向美国的个人账号提供自定义应用，要求使用英文、年满 18 岁并开启聊天记录。在 Gemini Enterprise 里，管理员可以添加同一个地址。

## 可以这样说 {#prompts}

> 帮我安排二月带孩子去圣迭戈的四天，想看鲸鱼，可能去动物园。加到 Tupa。

> 这是京都酒店的确认信，加到我 Tupa 里的日本行程。

> 把这张收据加到圣迭戈的行程。我付的钱，和 Riley 平分。

> 五月要去葡萄牙一周，还没有计划。先把里斯本和辛特拉记成想去的地方。

## 三个工具 {#tools}

| 工具           | 作用                                                                               |
| -------------- | ---------------------------------------------------------------------------------- |
| `import_trip`  | 一个新行程。可以只安排了一半，有还没定哪天的想法、标成“可能”的安排，或者没有日期。 |
| `add_to_trip`  | 给已有行程添加预订、安排或想法。Trip 会更新已经有的内容，不会重复添加。            |
| `add_expenses` | 花销，比如来自收据照片。你说明了的话，也包括谁付的钱、怎么分。                     |

每个工具都只生成链接，多试几次也没关系。支持通过 Streamable HTTP 连接远程 MCP 服务器的助手都能使用。

## 它不做什么 {#limits-of-use}

- 它看不到你的行程。保存前，由你在应用里选择加到哪个行程。
- 它不保存、不修改、不删除任何内容，只有你可以。
- 它不预订、不购买、不付款，也不核对价格。
- 它不读收据和邮件。读的是你的助手，可能会出错，所以请看一遍预览。

## 限制 {#limits}

- 一个行程最多 90 天、600 项安排和 200 个想法。
- 一个链接最多添加 100 项安排或 200 笔花销。
- 时间都是当地时间，时区写法如 Asia/Tokyo。
- 有些应用会截断超过约 6 KB 的链接。链接太长时连接器会提醒，请打开完整的链接，或让助手分成几部分。
- 一次请求最大 256 KB，一个链接最长 200,000 个字符。

## 隐私 {#privacy}

连接器没有账号，不保存也不记录你发送的内容。详情见[隐私政策](page:privacy#connector)，遇到问题请看[支持](page:support)。
