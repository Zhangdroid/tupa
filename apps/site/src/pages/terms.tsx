import { SOURCE } from '../address';
import type { Lang } from '../content';
import { Mail, type Text } from './kit';

const EULA = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

const en: Text = {
  tab: 'Terms · Tupa',
  title: ['Terms, in', '*plain words*'],
  lead: 'They cover the Tupa apps, Tupa on *your own server*, the *Trip connector* and this website. By using them, you agree to these terms. “We” is Zhuo Zhang, who makes Tupa.',
  since: 'In effect since December 22, 2026',
  parts: [
    {
      id: 'content',
      title: 'What you put in is yours',
      body: (
        <p>
          It stays where you keep it: on the server you chose, or on your devices and in your
          iCloud. We claim no rights to it. You are responsible for what you add and for who you
          share it with.
        </p>
      ),
    },
    {
      id: 'server',
      title: 'Your own server',
      body: (
        <>
          <p>
            If you run Tupa on a server, you look after it: who has an account, updates, backups,
            and what the hosting costs. We have no access and can’t restore data for you.
          </p>
          <p>
            The <a href={SOURCE}>source</a> has a license, which says what you may do with the code.
            Where the license and these terms differ, the license counts for the code.
          </p>
        </>
      ),
    },
    {
      id: 'connector',
      title: 'The Trip connector',
      body: (
        <>
          <p>
            It turns what your assistant sends into a link for Trip. It doesn’t book, buy or pay for
            anything, and doesn’t check prices, availability or opening times. Assistants can
            misread a booking or a receipt, so look at every import before you save it.
          </p>
          <p>
            Please don’t attack, overload or probe the connector, get around its limits, or use it
            for anything unlawful. We may block traffic that does.
          </p>
        </>
      ),
    },
    {
      id: 'others',
      title: 'Services from others',
      body: (
        <>
          <p>
            Tupa works with services that others run, such as your hosting, iCloud, maps, weather,
            photos, exchange rates and AI. Their own terms apply. What they answer can be late or
            wrong, so check amounts before you settle up with anyone, and times before you leave.
          </p>
          <p>
            For an app from the App Store, <a href={EULA}>Apple’s standard license agreement</a>{' '}
            applies too. Apple isn’t responsible for the app or its support.
          </p>
        </>
      ),
    },
    {
      id: 'availability',
      title: 'Changes to Tupa',
      body: (
        <p>
          We may change or stop parts of Tupa, including the connector and this website. We’ll tell
          you about significant changes ahead of time where we can. Your data stays where you keep
          it, even if we stop.
        </p>
      ),
    },
    {
      id: 'warranty',
      title: 'No warranty',
      body: (
        <p>
          We work hard to make Tupa reliable, but provide it as it is, without a promise that it is
          always available or free of mistakes. Keep your own copies of important bookings, tickets
          and files.
        </p>
      ),
    },
    {
      id: 'liability',
      title: 'Liability',
      body: (
        <p>
          As far as the law allows, we aren’t liable for indirect or consequential losses from using
          Tupa, such as a missed connection, a lost booking or lost data. Nothing here limits
          liability that the law doesn’t let us limit, or takes away your rights as a consumer.
        </p>
      ),
    },
    {
      id: 'law',
      title: 'Law',
      body: (
        <p>
          These terms are governed by the laws of the country where you live, and its courts can
          hear any dispute about them.
        </p>
      ),
    },
    {
      id: 'changes',
      title: 'Changes and questions',
      body: (
        <>
          <p>
            New terms are posted here with a new date. We’ll announce a significant change in the
            apps or on this website before it takes effect.
          </p>
          <p>
            Write to <Mail /> with any question.
          </p>
        </>
      ),
    },
  ],
};

const zh: Text = {
  tab: '条款 · Tupa',
  title: ['条款，', '*说得明白*'],
  lead: '适用于 Tupa 的应用、装在*你自己服务器*上的 Tupa、*Trip 连接器*和这个网站。使用它们就表示你同意这些条款。“我们”指 Tupa 的作者 Zhuo Zhang。',
  since: '自 2026 年 12 月 22 日起生效',
  parts: [
    {
      id: 'content',
      title: '你放进来的东西属于你',
      body: (
        <p>
          它留在你存放的地方：你选的服务器上，或者你的设备和 iCloud
          里。我们不主张任何权利。放什么进来、分享给谁，由你负责。
        </p>
      ),
    },
    {
      id: 'server',
      title: '你自己的服务器',
      body: (
        <>
          <p>
            如果你在服务器上运行
            Tupa，就由你来照看它：谁有账号、更新、备份，以及托管费用。我们没有访问权限，也没法替你恢复数据。
          </p>
          <p>
            <a href={SOURCE}>源代码</a>
            可以怎么用，以它的许可证为准。许可证和这些条款不一致时，代码部分按许可证。
          </p>
        </>
      ),
    },
    {
      id: 'connector',
      title: 'Trip 连接器',
      body: (
        <>
          <p>
            它把助手发来的内容变成 Trip
            能打开的链接。它不预订、不购买、不付款，也不核对价格、余位和营业时间。助手可能读错预订或收据，所以保存前请看一遍。
          </p>
          <p>
            请不要攻击、压垮或试探连接器，不要绕过它的限制，也不要用于违法的事。我们可能会拦截这样的请求。
          </p>
        </>
      ),
    },
    {
      id: 'others',
      title: '别人提供的服务',
      body: (
        <>
          <p>
            Tupa 会用到别人运营的服务，比如服务器托管、iCloud、地图、天气、照片、汇率和
            AI，它们各有自己的条款。它们给的结果可能过时或出错，所以结账前请核对金额，出发前请核对时间。
          </p>
          <p>
            从 App Store 下载的应用，还适用 <a href={EULA}>Apple 的标准许可协议</a>。Apple
            不对应用和支持负责。
          </p>
        </>
      ),
    },
    {
      id: 'availability',
      title: 'Tupa 的变化',
      body: (
        <p>
          我们可能改动或停止 Tupa
          的一部分，包括连接器和这个网站。有重大变化时，我们会尽量提前告诉你。即使我们停下来，你的数据也还在你存放的地方。
        </p>
      ),
    },
    {
      id: 'warranty',
      title: '不作保证',
      body: (
        <p>
          我们努力让 Tupa
          可靠，但它按现状提供，不保证一直可用或没有错误。重要的预订、票据和文件，请自己留一份。
        </p>
      ),
    },
    {
      id: 'liability',
      title: '责任',
      body: (
        <p>
          在法律允许的范围内，我们不对使用 Tupa
          造成的间接损失负责，比如误了转机、丢了预订或丢失数据。法律不允许限制的责任不受影响，你作为消费者的权利也不受影响。
        </p>
      ),
    },
    {
      id: 'law',
      title: '适用法律',
      body: <p>这些条款适用你居住国家的法律，当地法院可以审理相关争议。</p>,
    },
    {
      id: 'changes',
      title: '变更和问题',
      body: (
        <>
          <p>新的条款会放在这里并更新日期。有重大变更时，我们会在生效前通过应用或本网站告知。</p>
          <p>
            有任何问题，请写信到 <Mail />。
          </p>
        </>
      ),
    },
  ],
};

export const TERMS: Record<Lang, Text> = { en, zh };
