import type { Lang } from '../content';
import { docHref, homeHref, pageHref, TRIP, SOURCE } from '../address';
import { Mail, type Text } from './kit';

const en: Text = {
  tab: 'Support · Tupa',
  title: ['Need a hand?', '*Write to us.*'],
  lead: 'Send a question, a problem or an idea to *support@tupa.one*. A person reads *every message*.',
  brief: {
    title: 'Before you write',
    points: [
      <>
        Our address is <Mail />.
      </>,
      'Never send a password or a key.',
      'An import link contains the whole trip or receipt, so include one only if we may read it.',
    ],
  },
  parts: [
    {
      id: 'when',
      title: 'Can I use Tupa already?',
      body: (
        <p>
          <a href={TRIP}>Trip for iPhone</a> is on the App Store, and the Trip connector works with
          it. For everything else you need your own server, and{' '}
          <a href={homeHref('start')}>your AI can install it for you</a>. The{' '}
          <a href={SOURCE}>source is on GitHub</a>.
        </p>
      ),
    },
    {
      id: 'data',
      title: 'Where is my data?',
      body: (
        <p>
          On your own server, with a copy in each app. The first Trip app for iPhone has no server
          and keeps it on your device and in your iCloud. The{' '}
          <a href={pageHref('privacy')}>privacy policy</a> lists every service that is asked for
          something.
        </p>
      ),
    },
    {
      id: 'connector',
      title: 'How does the Trip connector work?',
      body: (
        <p>
          Your assistant turns a trip, a booking or a receipt into a link, and you check it in Trip
          before you save it. The <a href={docHref('trip-connector')}>connector guide</a> shows how
          to add it to Claude, ChatGPT or Gemini.
        </p>
      ),
    },
    {
      id: 'opens-in-browser',
      title: 'A link opened this website, not the app',
      body: (
        <p>
          The page shows what is in the link and can open it in Trip. Safari keeps a link in the
          browser when you are already on this website, so use the button that opens the app
          directly.
        </p>
      ),
    },
    {
      id: 'newer-version',
      title: 'A link needs a newer version',
      body: <p>Update Trip, then open the link again.</p>,
    },
    {
      id: 'delete',
      title: 'How do I delete everything?',
      body: (
        <>
          <p>
            <b>On your own server</b>, whoever runs it can remove the server with its database, its
            files and its backups. Then clear the website data in your browser and delete the apps.
          </p>
          <p>
            <b>In the first Trip app</b>, delete the trips you don’t want. To remove the rest from
            iCloud, open Settings on your iPhone, tap your name, then iCloud, then Manage Storage.
            Choose Trip, delete its data, and then delete the app.
          </p>
          <p>
            <b>For the connector</b>, remove it in the settings of your assistant. Your assistant
            keeps the chats with the links, so delete those there. The connector itself has kept
            nothing.
          </p>
        </>
      ),
    },
  ],
};

const zh: Text = {
  tab: '支持 · Tupa',
  title: ['需要帮忙？', '*写信给我们。*'],
  lead: '有问题、遇到故障或者有想法，请发到 *support@tupa.one*。*每一封*都有人看。',
  brief: {
    title: '写信之前',
    points: [
      <>
        我们的邮箱是 <Mail />。
      </>,
      '不要发送密码或密钥。',
      '导入链接里有完整的行程或收据，愿意让我们看到时才附上。',
    ],
  },
  parts: [
    {
      id: 'when',
      title: '现在能用 Tupa 了吗？',
      body: (
        <p>
          <a href={TRIP}>iPhone 版 Trip</a> 已经上架 App Store，Trip
          连接器可以和它一起用。其他应用需要你自己的服务器，
          <a href={homeHref('start')}>你的 AI 可以替你装好</a>。
          <a href={SOURCE}>源代码在 GitHub 上</a>。
        </p>
      ),
    },
    {
      id: 'data',
      title: '我的数据在哪里？',
      body: (
        <p>
          在你自己的服务器上，每个应用里也有一份副本。第一版 iPhone Trip
          没有服务器，数据在你的设备和 iCloud 里。
          <a href={pageHref('privacy')}>隐私政策</a>列出了应用会查询的每一个服务。
        </p>
      ),
    },
    {
      id: 'connector',
      title: 'Trip 连接器怎么用？',
      body: (
        <p>
          助手把行程、预订或收据变成一个链接，你在 Trip 里看过再保存。
          <a href={docHref('trip-connector')}>连接器说明</a>写了怎么把它加到 Claude、ChatGPT 或
          Gemini。
        </p>
      ),
    },
    {
      id: 'opens-in-browser',
      title: '链接打开的是网站，不是应用',
      body: (
        <p>
          网页会显示链接里的内容，也能在 Trip 里打开它。如果你本来就在这个网站上，Safari
          会把链接留在浏览器里，请用直接打开应用的那个按钮。
        </p>
      ),
    },
    {
      id: 'newer-version',
      title: '链接需要更新的版本',
      body: <p>先更新 Trip，再打开一次链接。</p>,
    },
    {
      id: 'delete',
      title: '怎么删除全部内容？',
      body: (
        <>
          <p>
            <b>在你自己的服务器上</b>
            ，由运行服务器的人删除服务器，连同数据库、文件和备份。然后清除浏览器里的网站数据，并删除应用。
          </p>
          <p>
            <b>在第一版 Trip 里</b>，删除不想保留的行程。要清除 iCloud 里剩下的内容，请打开 iPhone
            的“设置”，点按你的名字，再点 iCloud 和“管理储存空间”，选择
            Trip，删除数据，最后删除应用。
          </p>
          <p>
            <b>连接器</b>
            可以在助手的设置里移除。带链接的聊天由助手保存，请在那边删除。连接器本身没有保存任何内容。
          </p>
        </>
      ),
    },
  ],
};

export const SUPPORT: Record<Lang, Text> = { en, zh };
