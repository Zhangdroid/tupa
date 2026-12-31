import type { Lang } from '../content';
import { CONNECTOR, pageHref } from '../address';
import { Asks, Mail, type Text } from './kit';

const en: Text = {
  tab: 'Privacy · Tupa',
  title: ['Your data', '*stays with you.*'],
  lead: 'This is our privacy policy. It says *where your data is kept*, and *every outside service* that Tupa uses, with exactly what each one gets.',
  since: 'In effect since December 31, 2026',
  brief: {
    title: 'In short',
    points: [
      'Tupa keeps your data on a server that you choose. The first Trip app for iPhone keeps it on your devices and in your own iCloud.',
      'We have no accounts and no copy of what you keep.',
      'No ads, no cookies that follow you, and nothing is sold. On this website and in the demo we count visitors and pressed buttons, never who it was.',
      'Some features ask another service, for the weather for example. All of them are listed here.',
    ],
  },
  parts: [
    {
      id: 'covers',
      title: 'What this covers',
      body: (
        <>
          <p>There are two ways to use Tupa, and they keep your data in different places.</p>
          <ul>
            <li>
              <b>Tupa on your own server</b>, with apps that share one memory.
            </li>
            <li>
              <b>The first Trip app for iPhone</b>, which works without a server and uses your
              iCloud.
            </li>
          </ul>
          <p>
            This page also covers the two connectors for AI assistants, and this website. “We” is
            Zhuo Zhang, who makes Tupa.
          </p>
        </>
      ),
    },
    {
      id: 'server',
      title: 'Tupa on your own server',
      body: (
        <>
          <p>
            The server holds your account, your records and your original files. You run it, or
            someone you know does. We run no server for you, Tupa reports nothing to us, and we
            can’t open your server.
          </p>
          <p>
            Each app keeps a copy in your browser or on your phone, so it works without a
            connection, and sends your changes to the server.
          </p>
          <p>
            If the server is hosted by a company such as Cloudflare, that company stores the data
            under its own terms. Whoever runs the server can reach what is on it, so use one that
            belongs to you or to someone you trust.
          </p>
        </>
      ),
    },
    {
      id: 'ai',
      title: 'AI on your server',
      body: (
        <>
          <p>A new server uses no AI. There are three ways to add it.</p>
          <ul>
            <li>
              <b>The assistant inside the apps</b> is off until you choose Anthropic, OpenAI,
              DeepSeek or a model of your own in the settings. It can read everything you keep in
              Tupa. Your question and the records it needs go to the model you chose. It saves
              nothing until you agree. Your key is stored encrypted, and conversations stay on your
              server until you delete them. Whoever runs the server can also turn on a small model
              from Cloudflare for everyone on it. Cloudflare then gets your question with the
              conversation, the records it needs and sentences that fill a form. The app asks you
              before it sends anything, and you can turn it off in the settings.
            </li>
            <li>
              <b>Claude, ChatGPT and other assistants</b> can use only what you allow when you
              connect them, and you can take that back. If you let one edit Trip, Tupa tells it to
              ask you before it saves, but can’t make sure that it does.
            </li>
            <li>
              <b>A model for the whole server</b>, for search for example, can be added by whoever
              runs it, on their own computers or from one of these companies.
            </li>
          </ul>
          <p>
            What a hosted model or an assistant receives is handled under the privacy policy of the
            company that runs it.
          </p>
        </>
      ),
    },
    {
      id: 'new-trip',
      title: 'What Trip on your server asks for',
      body: (
        <>
          <p>
            Your server asks most of these services for you, so they see the address of the server.
            None of them gets your account or the name of a trip.
          </p>
          <Asks
            of={[
              [
                <a href="https://open-meteo.com/en/terms">Open-Meteo</a>,
                'For the weather: the position of the place, rounded to about 10 km. For days it can’t forecast, also the dates, moved to past years for days still to come.',
              ],
              [
                <a href="https://www.apple.com/legal/privacy/">Apple Maps</a>,
                'For places, if the server is set up for it: the words you search for, the names and addresses of plans that have no position yet, your language, and roughly where your destinations are. The iPhone app asks Apple itself, which then sees your IP address.',
              ],
              [
                <a href="https://openfreemap.org/privacy/">OpenFreeMap</a>,
                'For the map: the part of the world it shows. Your browser or phone loads it directly, so OpenFreeMap sees your IP address, but not your plans.',
              ],
              [
                <a href="https://frankfurter.dev">Frankfurter</a>,
                'For exchange rates, unless the server turns this off: two currency codes and the days, never an amount.',
              ],
              [
                <a href="https://aerodatabox.com">AeroDataBox</a>,
                'For a flight, if the server is set up for it: its number and date.',
              ],
              [
                <a href="https://unsplash.com/privacy">Unsplash</a>,
                'For photos, if the server is set up for it: the city and country, and later which photo you chose. The photos load from Unsplash itself, which sees your IP address.',
              ],
              [
                'Wikidata, Wikipedia and Wikimedia Commons',
                'For a photo of a sight and a few lines about it, unless the server turns this off: the position of the sight, rounded to about 1 km, your language, and then the article about it. The photos load from Wikimedia itself, which sees your IP address.',
              ],
            ]}
          />
          <p>
            The server forgets the answers within a day. Apple Maps or Google Maps open with the
            place only when you tap them.
          </p>
        </>
      ),
    },
    {
      id: 'first-trip',
      title: 'The first Trip app for iPhone',
      body: (
        <>
          <p>
            Your trips, bookings, travelers and expenses are in a database on your device. To keep
            your devices the same and to share a trip, the app uses your own iCloud. Apple stores
            that data under{' '}
            <a href="https://www.apple.com/legal/privacy/">Apple’s privacy policy</a>. We can’t read
            it and have no copy.
          </p>
          <p>
            People you invite to a trip can see and change it. Apple keeps a shared trip in the
            iCloud of the person who shared it.
          </p>
          <p>Speech that you dictate becomes text on your iPhone and is sent to nobody.</p>
        </>
      ),
    },
    {
      id: 'first-trip-asks',
      title: 'What the first Trip app asks for',
      body: (
        <>
          <Asks
            of={[
              [
                <>
                  <a href="https://frankfurter.dev">Frankfurter</a> and{' '}
                  <a href="https://github.com/fawazahmed0/exchange-api">exchange-api</a>
                </>,
                'For exchange rates: two currency codes and a date.',
              ],
              [
                <a href="https://www.apple.com/legal/privacy/">Apple Maps</a>,
                'For places and the map: the words you search for, and the names of places in your plans.',
              ],
              [
                <a href="https://unsplash.com/privacy">Unsplash</a>,
                'For covers: the places of your trip, and which photo you chose. This website asks for the app, without your IP address. The photos load from Unsplash itself, which sees it.',
              ],
              [
                'Apple’s weather service',
                'For the weather: the position of the destination, rounded to about 1 km, and its time zone, never where you are. This website asks for the app.',
              ],
              [
                <a href="https://aerodatabox.com">AeroDataBox</a>,
                'For a flight: its number and date. This website asks for the app.',
              ],
              [
                'Wikidata, Wikipedia and Wikimedia Commons',
                'For photos of sights: the position of a stop, rounded to about 1 km, and then public articles and pictures nearby. They see your IP address. You can turn off Landmark photos in Settings.',
              ],
            ]}
          />
          <p>
            Exchange rates and maps come straight from the services, so those see your IP address.
            Where this website asks for the app, it keeps the answers so the next person gets them
            sooner: photos for a day, weather for 30 minutes, and flights for good. It keeps nothing
            about who asked, and counts requests from one address only for a minute, to prevent
            abuse.
          </p>
          <p>Directions open in another app, with the destination, only when you tap them.</p>
        </>
      ),
    },
    {
      id: 'connector',
      title: 'The Trip connector',
      body: (
        <>
          <p>
            The connector at <code>{CONNECTOR}</code> lets an assistant such as Claude or ChatGPT
            hand a trip, a booking or an expense to Trip. The assistant sends the details, the
            connector checks them and returns a link. It stores nothing, writes nothing to a log,
            and forgets the details when the request ends.
          </p>
          <p>
            Your assistant is run by another company. The chat, and the link in it, are handled
            under that company’s privacy policy.
          </p>
        </>
      ),
    },
    {
      id: 'relay',
      title: 'Tupa in the ChatGPT directory',
      body: (
        <>
          <p>
            When you choose Tupa in the directory of ChatGPT, ChatGPT reaches your server through{' '}
            <code>mcp.tupa.one/my</code>, which we run. It passes on:
          </p>
          <ul>
            <li>the address of your server, which you type once,</li>
            <li>what ChatGPT asks your server for, and what your server answers,</li>
            <li>the keys with which your server knows this connection.</li>
          </ul>
          <p>
            All of it is there only while a request runs. We keep none of it, write none of it to a
            log and use it for nothing else. The address and the keys are handed to ChatGPT
            encrypted, so that nobody but this relay can read them. Your password goes only to your
            own server.
          </p>
          <p>
            Your browser keeps an encrypted cookie for up to an hour while you connect, and
            remembers the address you typed. To prevent abuse, Cloudflare holds your IP address for
            up to a minute when you send the address.
          </p>
          <p>
            You choose on your own server what ChatGPT may see, and you can end it there at any
            time. If you would rather not use the relay, add the address of your server to ChatGPT
            yourself. What ChatGPT receives is handled under OpenAI’s privacy policy.
          </p>
        </>
      ),
    },
    {
      id: 'links',
      title: 'Import links',
      body: (
        <>
          <p>
            Everything an import link holds comes after the <code>#</code>. Browsers never send that
            part to a server. The page reads it in your browser, shows a preview and sends nothing.
          </p>
          <p>
            The link is compressed, not encrypted. Anyone who has it can read what is in it, so
            share it only with people who may know those details.
          </p>
        </>
      ),
    },
    {
      id: 'website',
      title: 'This website and the demo',
      body: (
        <>
          <p>
            They set no cookies. We want to know whether they are of use, so we count three things.
            None of it exists on your own server or in the apps.
          </p>
          <ul>
            <li>
              <b>Which buttons are pressed.</b> We add up the name of the button or of the feature
              used in the demo, the page, the language, the site you came from, such as x.com, and
              the hour. These sums hold no IP address, no browser and nothing that stands for you,
              and never what you type. Your tab remembers this until it is sent, and the site you
              came from until you close it. If your browser asks not to be tracked (Do Not Track or
              Global Privacy Control), we send none of this.{' '}
            </li>
            <li>
              <b>How many people come in a day.</b> To count you once, your IP address and the name
              of your browser are mixed with a random number into a code that nobody can turn back.
              We keep only the code. After at most a day the random number and all codes are
              deleted, so nobody can tell that you came again.
            </li>
            <li>
              <b>How many visits there are.</b> Cloudflare Web Analytics counts them, with the page,
              the site someone came from, the country, the kind of browser and how fast the page
              was. It uses no cookies and doesn’t recognize you later. A script from Cloudflare does
              this.
            </li>
          </ul>
          <p>
            Only the page that opens import links has none of this, because its address holds a
            trip.
          </p>
          <p>
            Cloudflare delivers the websites and the connectors, and may log details of a request,
            such as your IP address, the time and your browser, under{' '}
            <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a>. To
            prevent abuse, it holds your IP address for up to a minute when a count arrives. We
            turned off the logs that we could see, which leaves us totals.
          </p>
        </>
      ),
    },
    {
      id: 'mail',
      title: 'When you write to us',
      body: <p>We get your address and what you wrote, and use them only to answer you.</p>,
    },
    {
      id: 'choices',
      title: 'Your choices',
      body: (
        <>
          <p>
            You decide what goes into Tupa and can delete it at any time. The{' '}
            <a href={`${pageHref('support')}#delete`}>support page</a> shows how. Apart from mail
            you sent us, we hold nothing about you that we could show, correct or delete. For that,
            just ask.
          </p>
          <p>Tupa isn’t made for children, and we don’t knowingly collect anything about them.</p>
        </>
      ),
    },
    {
      id: 'changes',
      title: 'Changes and questions',
      body: (
        <>
          <p>
            If the way Tupa handles data changes, this page and its date change first. If we would
            ever receive data that we don’t receive today, the apps will ask you before.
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
  tab: '隐私 · Tupa',
  title: ['你的数据，', '*留在你那里。*'],
  lead: '这是我们的隐私政策，说明*数据存在哪里*，以及应用会*向哪些服务查询*、每个服务会收到什么。',
  since: '自 2026 年 12 月 31 日起生效',
  brief: {
    title: '简单说',
    points: [
      'Tupa 把数据存在你选的服务器上。第一版 iPhone Trip 把数据存在你的设备和你自己的 iCloud 里。',
      '我们没有账号系统，也没有你行程的副本。',
      '没有广告，没有跟踪用的 Cookie，也不出售任何东西。在这个网站和演示站上，我们只统计有多少人来、哪些按钮被按过，不知道是谁。',
      '有些功能要向别的服务查询，比如天气。这里列出了全部。',
    ],
  },
  parts: [
    {
      id: 'covers',
      title: '适用范围',
      body: (
        <>
          <p>使用 Tupa 有两种方式，数据存放的地方不同。</p>
          <ul>
            <li>
              <b>装在你自己服务器上的 Tupa</b>，各个应用共用一份记忆。
            </li>
            <li>
              <b>第一版 iPhone Trip</b>，不需要服务器，使用你的 iCloud。
            </li>
          </ul>
          <p>这里也包括给 AI 助手用的两个连接器和这个网站。“我们”指 Tupa 的作者 Zhuo Zhang。</p>
        </>
      ),
    },
    {
      id: 'server',
      title: '装在你自己服务器上的 Tupa',
      body: (
        <>
          <p>
            服务器上存着你的账号、记录和原始文件。服务器由你或你认识的人运行。我们不替你运行服务器，Tupa
            不会向我们汇报任何内容，我们也打不开你的服务器。
          </p>
          <p>
            每个应用会在浏览器或手机里留一份副本，没有网络也能用，之后再把你的改动同步到服务器。
          </p>
          <p>
            如果服务器放在 Cloudflare
            这类公司，数据由那家公司按它的条款保存。运行服务器的人能接触到上面的内容，所以请使用属于你自己或你信任的人的服务器。
          </p>
        </>
      ),
    },
    {
      id: 'ai',
      title: '服务器上的 AI',
      body: (
        <>
          <p>新装好的服务器不使用任何 AI。之后有三种方式可以加上。</p>
          <ul>
            <li>
              <b>应用里的助手</b>：你在设置里选好 Anthropic、OpenAI、DeepSeek
              或自己的模型后才会开启。它能读到你存在 Tupa
              里的全部内容。你的问题和回答需要的记录会发给你选的模型。你同意之前，它什么都不会保存。你的密钥加密存放，对话留在你的服务器上，直到你删除。运行服务器的人也可以为所有人打开
              Cloudflare 的一个小模型。Cloudflare
              会收到你的问题和对话、回答需要的记录，以及用来填表的句子。应用会先征得你同意再发送，你也可以在设置里关掉。
            </li>
            <li>
              <b>Claude、ChatGPT 等助手</b>
              ：只能用到你在连接时允许的内容，你可以随时收回。如果你允许它编辑 Trip，Tupa
              会要求它先问你再保存，但无法保证它每次都照做。
            </li>
            <li>
              <b>整台服务器用的模型</b>
              ：比如用来搜索，由运行服务器的人添加，可以在自己的电脑上，也可以来自这些公司。
            </li>
          </ul>
          <p>云端模型和助手收到的内容，按运营它的公司的隐私政策处理。</p>
        </>
      ),
    },
    {
      id: 'new-trip',
      title: '服务器上的 Trip 会查询什么',
      body: (
        <>
          <p>
            大部分服务由你的服务器代为查询，它们看到的是服务器的地址。它们都不会收到你的账号和行程名称。
          </p>
          <Asks
            of={[
              [
                <a href="https://open-meteo.com/en/terms">Open-Meteo</a>,
                '查天气：地点的位置，精确到约 10 公里。预报覆盖不到的日子还会发送日期，还没到的日子会换成往年的同一天。',
              ],
              [
                <a href="https://www.apple.com/legal/privacy/">Apple 地图</a>,
                '查地点（服务器设置后才有）：你输入的文字、还没有位置的安排的名称和地址、你的语言，以及目的地的大致位置。iPhone 应用会直接向 Apple 查询，这时它会看到你的 IP 地址。',
              ],
              [
                <a href="https://openfreemap.org/privacy/">OpenFreeMap</a>,
                '显示地图：地图上显示的是哪个区域。地图由你的浏览器或手机直接加载，所以它会看到你的 IP 地址，但看不到你的安排。',
              ],
              [
                <a href="https://frankfurter.dev">Frankfurter</a>,
                '查汇率（服务器可以关闭）：两个货币代码和日期，绝不包括金额。',
              ],
              [
                <a href="https://aerodatabox.com">AeroDataBox</a>,
                '查航班（服务器设置后才有）：航班号和日期。',
              ],
              [
                <a href="https://unsplash.com/privacy">Unsplash</a>,
                '找照片（服务器设置后才有）：城市和国家，以及你之后选了哪张照片。照片直接从 Unsplash 加载，它会看到你的 IP 地址。',
              ],
              [
                'Wikidata、维基百科和维基共享资源',
                '找景点的照片和简介（服务器可以关闭）：景点的大致位置（精确到约 1 公里）、你的语言，然后是介绍它的条目。照片直接从维基媒体加载，它会看到你的 IP 地址。',
              ],
            ]}
          />
          <p>
            服务器会在一天内忘掉这些结果。只有在你点按时，才会带着地点打开 Apple 地图或 Google
            地图。
          </p>
        </>
      ),
    },
    {
      id: 'first-trip',
      title: '第一版 iPhone Trip',
      body: (
        <>
          <p>
            你的行程、预订、同行的人和花销存在设备上的数据库里。在多台设备间同步或分享行程时，应用使用你自己的
            iCloud。这些数据由 Apple 按{' '}
            <a href="https://www.apple.com/legal/privacy/">Apple 的隐私政策</a>
            保存，我们看不到，也没有副本。
          </p>
          <p>你邀请的人可以查看和修改这个行程。分享的行程由 Apple 保存在分享者的 iCloud 里。</p>
          <p>语音输入在你的 iPhone 上转成文字，不会发送给任何人。</p>
        </>
      ),
    },
    {
      id: 'first-trip-asks',
      title: '第一版 Trip 会查询什么',
      body: (
        <>
          <Asks
            of={[
              [
                <>
                  <a href="https://frankfurter.dev">Frankfurter</a> 和{' '}
                  <a href="https://github.com/fawazahmed0/exchange-api">exchange-api</a>
                </>,
                '查汇率：两个货币代码和一个日期。',
              ],
              [
                <a href="https://www.apple.com/legal/privacy/">Apple 地图</a>,
                '查地点和显示地图：你搜索的文字，以及安排里的地点名称。',
              ],
              [
                <a href="https://unsplash.com/privacy">Unsplash</a>,
                '找封面：行程里的地点，以及你选了哪张照片。由本网站代为查询，不会带上你的 IP 地址。照片直接从 Unsplash 加载，这时它会看到。',
              ],
              [
                'Apple 的天气服务',
                '查天气：目的地的位置（精确到约 1 公里）和时区，绝不包括你所在的位置。由本网站代为查询。',
              ],
              [
                <a href="https://aerodatabox.com">AeroDataBox</a>,
                '查航班：航班号和日期。由本网站代为查询。',
              ],
              [
                'Wikidata、维基百科和维基共享资源',
                '找景点照片：某一站的位置（精确到约 1 公里），再取附近的公开条目和图片。它们会看到你的 IP 地址。你可以在设置里关闭景点照片。',
              ],
            ]}
          />
          <p>
            汇率和地图直接来自这些服务，所以它们会看到你的 IP
            地址。由本网站代为查询的内容会保留结果，让下一个人更快拿到：照片保留一天，天气保留 30
            分钟，航班一直保留。网站不记录是谁查的，只会在一分钟内统计同一地址的请求次数，用来防止滥用。
          </p>
          <p>只有在你点按时，才会带着目的地打开另一个应用来导航。</p>
        </>
      ),
    },
    {
      id: 'connector',
      title: 'Trip 连接器',
      body: (
        <>
          <p>
            连接器的地址是 <code>{CONNECTOR}</code>。它让 Claude、ChatGPT
            这样的助手把行程、预订或花销交给
            Trip。助手发来内容，连接器检查后返回一个链接。它不保存内容，不写进日志，请求结束就忘掉。
          </p>
          <p>你的助手由另一家公司运营。聊天内容和其中的链接，按那家公司的隐私政策处理。</p>
        </>
      ),
    },
    {
      id: 'relay',
      title: 'ChatGPT 插件目录里的 Tupa',
      body: (
        <>
          <p>
            在 ChatGPT 的插件目录里选择 Tupa 时，ChatGPT 会通过我们运行的中转{' '}
            <code>mcp.tupa.one/my</code> 连到你的服务器。经过中转的有：
          </p>
          <ul>
            <li>你的服务器地址，由你填写一次；</li>
            <li>ChatGPT 向你的服务器请求的内容，以及服务器的回答；</li>
            <li>你的服务器用来认出这个连接的密钥。</li>
          </ul>
          <p>
            这些只在处理请求时存在。我们不保存，不写进日志，也不作别的用途。地址和密钥会加密后交给
            ChatGPT 保管，只有这个中转能读。你的密码只会交给你自己的服务器。
          </p>
          <p>
            连接时，你的浏览器会保留一个加密的
            Cookie，最多一小时，并记住你填的地址。为了防止滥用，你提交地址时，Cloudflare 会把你的 IP
            地址最多保留一分钟。
          </p>
          <p>
            ChatGPT 能看什么，由你在自己的服务器上选择，也可以随时在那里断开。不想经过中转，可以在
            ChatGPT 里直接添加你服务器的地址。ChatGPT 收到的内容，按 OpenAI 的隐私政策处理。
          </p>
        </>
      ),
    },
    {
      id: 'links',
      title: '导入链接',
      body: (
        <>
          <p>
            导入链接的全部内容都在 <code>#</code>{' '}
            后面，浏览器从不把这部分发给服务器。网页在你的浏览器里读取它并显示预览，不发送任何内容。
          </p>
          <p>
            链接只是压缩过，没有加密。拿到链接的人都能看到里面的内容，所以只分享给可以知道这些的人。
          </p>
        </>
      ),
    },
    {
      id: 'website',
      title: '这个网站和演示站',
      body: (
        <>
          <p>
            它们不使用
            Cookie。我们想知道它们有没有用，所以统计三样东西。你自己的服务器和应用里都没有这些统计。
          </p>
          <ul>
            <li>
              <b>哪些按钮被按过。</b>
              我们只累加次数：按钮的名字或演示站里用到的功能名、页面、语言、你从哪个网站来（比如
              x.com），以及是哪个小时。这些总数里没有你的 IP
              地址、浏览器或任何代表你的编号，也绝不包括你输入的内容。发送之前，这些只记在当前标签页里；你从哪个网站来，关掉标签页就忘了。如果你的浏览器要求不被跟踪（Do
              Not Track 或 Global Privacy Control），就什么都不发送。
            </li>
            <li>
              <b>一天有多少人来。</b>
              为了一天只算你一次，我们把你的 IP
              地址和浏览器名称跟一个随机数混在一起，算成一个谁也还原不了的代码，只保存这个代码。最多一天后，随机数和所有代码都会删掉，谁也看不出你又来过。
            </li>
            <li>
              <b>有多少次访问。</b>由 Cloudflare Web Analytics
              统计，包括页面、来源网站、国家、浏览器种类和打开的快慢。它不用
              Cookie，之后也认不出你。这项统计用的是 Cloudflare 的脚本。
            </li>
          </ul>
          <p>只有打开导入链接的页面这些都没有，因为它的地址里有行程内容。</p>
          <p>
            网站和连接器由 Cloudflare 提供，它可能按{' '}
            <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare 的隐私政策</a>
            记录请求信息，比如你的 IP 地址、时间和浏览器。收到统计时，它会把你的 IP
            地址最多保留一分钟，用来防止滥用。我们关掉了自己能看到的日志，只剩总数。
          </p>
        </>
      ),
    },
    {
      id: 'mail',
      title: '给我们写信',
      body: <p>我们会收到你的邮箱地址和信的内容，只用来回复你。</p>,
    },
    {
      id: 'choices',
      title: '你的选择',
      body: (
        <>
          <p>
            放什么进 Tupa 由你决定，也随时可以删除，
            <a href={`${pageHref('support')}#delete`}>支持页面</a>
            写了怎么做。除了你寄来的邮件，我们没有任何关于你的内容可供查看、更正或删除。想处理邮件，告诉我们就行。
          </p>
          <p>Tupa 不是为儿童设计的，我们不会有意收集儿童的任何信息。</p>
        </>
      ),
    },
    {
      id: 'changes',
      title: '变更和问题',
      body: (
        <>
          <p>
            如果 Tupa
            处理数据的方式有变，会先更新这个页面和日期。如果我们将来要接收现在不接收的数据，应用会先征求你的同意。
          </p>
          <p>
            有任何问题，请写信到 <Mail />。
          </p>
        </>
      ),
    },
  ],
};

export const PRIVACY: Record<Lang, Text> = { en, zh };
