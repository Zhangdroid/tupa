---
name: 给开发者
title: *里面*有什么， | 怎么*和它对话*
lead: 一台服务器，带*开放的 HTTP 接口*，用 MCP 连接助手，每个部分都*可以替换*。
thing: server
about: 接口、MCP、各个部分和全部技术指南
---

## 组成部分 {#parts}

这一页只讲大概，详细内容在开发者网站 [dev.tupa.one](https://dev.tupa.one)。

![应用建在服务器上，服务器建在你自己选的数据库、文件存储和 AI 模型上](draw:floors)

| 部分     | 作用                               | 可以是                                 |
| -------- | ---------------------------------- | -------------------------------------- |
| 服务器   | 账号、记录、同步、文件、搜索、共享 | Node.js、Docker 或 Cloudflare Workers  |
| 数据库   | 记录和修改历史                     | SQLite 或 Cloudflare D1                |
| 文件存储 | 照片和其他文件，原样保存           | 磁盘、Cloudflare R2 或 S3              |
| AI       | 只有打开后才会用到                 | Anthropic、OpenAI、DeepSeek 或本地模型 |
| 应用     | 浏览器里的网页，或 iPhone 应用     | 任何会用这个接口的程序                 |

它们可以分开选择，比如服务器在自己的电脑上，文件放在 S3。

## 记录和空间 {#records}

你存的一切都是记录。每条记录有一个类型，比如 `tupa.note`，并且属于一个空间。空间是同步和共享的边界：一次旅行是一个空间，你的个人内容是另一个。记录可以指向文件，文件以 SHA-256 哈希值命名。

每次修改都按顺序保留。客户端询问上次之后有什么新内容，并在能联网时发出自己的修改。

## HTTP 接口 {#api}

[dev.tupa.one](https://dev.tupa.one/api) 列出了全部请求，每个都有例子，多数可以直接在网页里试。你自己的服务器也在 `/openapi.json` 描述它们。程序用个人令牌登录，令牌通过 `POST /v1/me/tokens` 创建：

```sh
curl 'https://tupa.example.com/v1/records?type=tupa.note' \
  -H "Authorization: Bearer $TUPA_TOKEN"
```

仓库里的 `@tupa/sdk` 是 TypeScript 客户端，包括离线副本。技术指南都是英文的。

- [数据和同步](repo:docs/data/protocol.md)
- [账号和令牌](repo:docs/access/cloud-auth.md)
- [离线使用](repo:docs/sync/offline.md)

## MCP {#mcp}

助手通过 Streamable HTTP 连接 `/mcp`，用 OAuth 或令牌登录。它们可以搜索和读取主人允许的内容，也可以向支持的应用提出修改。

- [连接一个助手](repo:docs/memory/cloud-mcp.md)
- [让助手写入应用](repo:docs/memory/assistant-tools.md)

## 替换一个部分 {#extend}

- [写一个适配器](repo:docs/build/extensions.md)，接入别的存储、模型或照片来源
- [自由搭配主机、存储和模型](repo:docs/operate/portability.md)
- [用我们的测试检查你自己的服务器](repo:conformance/README.md)，任何语言都行

## 参与 Tupa 的开发 {#contribute}

- [认识这个仓库](repo:docs/build/repository.md)
- [全部技术指南](repo:docs/README.md)
- [提交改动](repo:CONTRIBUTING.md)
- [报告安全漏洞](repo:SECURITY.md)，请私下联系

## 许可证 {#license}

Tupa 使用 [GNU AGPL 3.0](repo:LICENSE)。如果你改了它，并通过网络提供给别人用，请把改动也分享给他们。用 `pnpm new-app` 做的应用会用到 Tupa 的共用部分，所以也一样。

SDK、记录类型、检查其他服务器的测试和示例使用 MIT 许可证。只用这些，或者只用接口的应用，可以选择任何许可证。
