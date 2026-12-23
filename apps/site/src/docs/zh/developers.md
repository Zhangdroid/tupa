---
name: 给开发者
title: *里面*有什么， | 怎么*和它对话*
lead: 一台服务器，带*开放的 HTTP 接口*，用 MCP 连接助手，每个部分都*可以替换*。
thing: server
about: 各个部分、许可证，以及开发者网站
---

## 组成部分 {#parts}

![应用建在服务器上，服务器建在你自己选的数据库、文件存储和 AI 模型上](draw:floors)

| 部分     | 作用                               | 可以是                                 |
| -------- | ---------------------------------- | -------------------------------------- |
| 服务器   | 账号、记录、同步、文件、搜索、共享 | Node.js、Docker 或 Cloudflare Workers  |
| 数据库   | 记录和修改历史                     | SQLite 或 Cloudflare D1                |
| 文件存储 | 照片和其他文件，原样保存           | 磁盘、Cloudflare R2 或 S3              |
| AI       | 只有打开后才会用到                 | Anthropic、OpenAI、DeepSeek 或本地模型 |
| 应用     | 浏览器里的网页，或 iPhone 应用     | 任何会用这个接口的程序                 |

它们可以分开选择，比如服务器在自己的电脑上，文件放在 S3。

## 开发者网站 {#site}

详细内容在 [dev.tupa.one](https://dev.tupa.one)，例子可以直接在网页里运行：

- [开始](https://dev.tupa.one/start)：从零到第一条记录
- [HTTP 接口](https://dev.tupa.one/api)：全部请求，多数可以当场试
- [AI 工具](https://dev.tupa.one/tools)：助手通过 MCP 能调用什么
- [记录类型](https://dev.tupa.one/types)：存下来的内容长什么样
- [指南](https://dev.tupa.one/guides)：同步、离线使用、替换某个部分、检查你自己的服务器等，目前只有英文

## 参与 Tupa 的开发 {#contribute}

- [认识这个仓库](repo:docs/build/repository.md)
- [提交改动](repo:CONTRIBUTING.md)
- [报告安全漏洞](repo:SECURITY.md)，请私下联系

## 许可证 {#license}

Tupa 使用 [GNU AGPL 3.0](repo:LICENSE)。如果你改了它，并通过网络提供给别人用，请把改动也分享给他们。用 `pnpm new-app` 做的应用会用到 Tupa 的共用部分，所以也一样。

SDK、记录类型、检查其他服务器的测试和示例使用 MIT 许可证。只用这些，或者只用接口的应用，可以选择任何许可证。
