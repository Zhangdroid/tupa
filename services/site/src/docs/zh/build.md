---
name: 做一个应用
title: 你的应用， | 用*同一套地基*
lead: 登录、同步、离线、设置和设计*都做好了*，你只要带来*想法*。
thing: computer
about: 一条命令，得到一个已经能用的应用
---

## 一条命令开始 {#begin}

![刚做好的新应用，已经有一个清单，还没有改过](beside:new-app)

[装好 Tupa](docs:install#computer) 之后，在它的文件夹里运行：

```sh
pnpm new-app reading --name Reading --zh 阅读
pnpm install
pnpm --filter @tupa/reading dev
```

你会得到一个马上能用的小应用，网页版和 iPhone 版都有。接下来换成你的主题、文字和界面。

## 也可以交给 AI {#ai}

这个仓库写得让编程助手也能直接上手。在 Tupa 的文件夹里打开它，告诉它你想要什么：

> 做一个新的 Tupa 应用，记录我读过的书，有列表、评分和笔记。按 docs/build/new-app.md 来做，每做好一个界面先给我看。

## 不用自己做的部分 {#included}

- **账号**：所有应用只登录一次，支持通行密钥和扫码。
- **记录**：离线能用，在设备之间同步，也能搜索。
- **共享**：一个链接就能邀请别人。
- **AI**：说明有哪些字段以后，助手就能读取新应用的记录。
- **设置**：语言、颜色、货币等都是共用的。
- **设计**：控件、图标、动效和插画，风格一致。

## 自己的记录类型 {#records}

应用用一个小文件描述自己的记录，服务器不用改，也不用你写代码。如果已有的类型合适，比如笔记或地点，就直接用它，这样其他应用也能用到。

## 放到服务器上 {#install}

`apps` 文件夹里的应用都是你的 Tupa 的一部分。下次启动或[更新](docs:backup#update)服务器后，它就会出现在首页。

## 继续 {#more}

- [做一个新应用](repo:docs/build/new-app.md)，完整的十个步骤
- [定义自己的记录类型](repo:docs/build/app-data.md)
- [Tupa 的样子、动作和语气](repo:packages/shared/design/language.md)
- [给开发者](docs:developers)，应用下面的那些部分
