import type { Lang } from '../content';
import { CONNECTOR, pageHref, TRIP } from '../address';
import { ChatGPT, Claude } from '../sections/Logos';
import type { Text } from './kit';

const Url = () => <code>{CONNECTOR}</code>;

const en: Text = {
  tab: 'Trip connector · Tupa',
  title: ['From the chat', '*into your trip*'],
  lead: 'The Trip connector lets *Claude, ChatGPT or Gemini* hand trips, bookings and receipts to Trip. You get *one link*, look at what is in it, and save it.',
  parts: [
    {
      id: 'how',
      title: 'How it works',
      body: (
        <>
          <p>
            Ask your assistant to add something to Trip. It sends the details to the connector,
            which checks them and returns a link. Open the link on your iPhone. Trip shows what is
            in it and saves nothing before you agree.
          </p>
          <p>
            If the link opens in a browser, <a href={pageHref('i')}>this website</a> shows the same
            preview. Everything in the link stays on your device.
          </p>
          <p>
            The links open in <a href={TRIP}>Trip for iPhone</a> or in Trip on your own server. The
            connector has nothing to do with your own Tupa server and can’t reach it.
          </p>
        </>
      ),
    },
    {
      id: 'claude',
      title: 'Add it to Claude',
      body: (
        <>
          <ol>
            <li>On claude.ai or in the desktop app, open Customize, then Connectors.</li>
            <li>Choose Add custom connector.</li>
            <li>
              Enter the name Tupa and the address <Url />. Leave sign-in off.
            </li>
            <li>In a chat, turn it on in the + menu under Connectors.</li>
          </ol>
          <p>After that it also works in the Claude mobile apps.</p>
        </>
      ),
    },
    {
      id: 'chatgpt',
      title: 'Add it to ChatGPT',
      body: (
        <>
          <ol>
            <li>On chatgpt.com, open Plugins, then choose + and Add custom MCP server.</li>
            <li>
              Enter the address <Url /> and choose No authentication.
            </li>
            <li>
              Accept the notice about custom servers, choose Create as a plugin, and install it.
            </li>
            <li>In a chat, mention it with @ and ask for what you need.</li>
          </ol>
          <p>ChatGPT offers this on the web, and not in every plan.</p>
        </>
      ),
    },
    {
      id: 'gemini',
      title: 'Add it to Gemini',
      body: (
        <>
          <ol>
            <li>
              On gemini.google.com, open Settings, then Connected Apps, and choose Add a custom app.
            </li>
            <li>
              Enter the address <Url />, choose Next and follow the prompts. It needs no sign-in.
            </li>
            <li>In a chat, type @ and choose Tupa.</li>
          </ol>
          <p>
            For now, Google offers custom apps to personal accounts in the US, in English, for
            people 18 and over with chat history turned on. In Gemini Enterprise, an administrator
            can add the same address.
          </p>
        </>
      ),
    },
    {
      id: 'prompts',
      title: 'Things to ask',
      body: (
        <ul className="says">
          <li>
            Plan four days in San Diego in February with the kids. We want whale watching and maybe
            the zoo. Add it to Tupa.
          </li>
          <li>Here’s the confirmation for our hotel in Kyoto. Add it to my Japan trip in Tupa.</li>
          <li>Add this receipt to my San Diego trip. I paid, and we split it with Riley.</li>
          <li>
            We have a week in Portugal in May but no plan yet. Put Lisbon and Sintra in as ideas.
          </li>
        </ul>
      ),
    },
    {
      id: 'tools',
      title: 'Its three tools',
      body: (
        <>
          <dl className="asks">
            <div>
              <dt>
                <code>import_trip</code>
              </dt>
              <dd>
                A new trip. It may be half planned, with ideas that have no day, plans marked maybe,
                or no dates at all.
              </dd>
            </div>
            <div>
              <dt>
                <code>add_to_trip</code>
              </dt>
              <dd>
                Bookings, plans or ideas for a trip you already have. Trip updates what it knows
                instead of adding it twice.
              </dd>
            </div>
            <div>
              <dt>
                <code>add_expenses</code>
              </dt>
              <dd>
                Expenses, for example from photos of receipts, with who paid and how it is split if
                you say so.
              </dd>
            </div>
          </dl>
          <p>
            Each one only makes a link, so asking again does no harm. Any assistant that supports
            remote MCP servers over Streamable HTTP can use them.
          </p>
        </>
      ),
    },
    {
      id: 'limits-of-use',
      title: 'What it doesn’t do',
      body: (
        <ul>
          <li>It can’t see your trips. You choose the trip in the app before you save.</li>
          <li>It doesn’t save, change or delete anything. Only you can.</li>
          <li>It doesn’t book, buy or pay for anything, or check prices.</li>
          <li>
            It doesn’t read receipts or mail. Your assistant does, and can make mistakes, so look at
            the preview.
          </li>
        </ul>
      ),
    },
    {
      id: 'limits',
      title: 'Limits',
      body: (
        <ul>
          <li>A trip has up to 90 days, 600 plans and 200 ideas.</li>
          <li>One link adds up to 100 plans or 200 expenses.</li>
          <li>Times are local to the place, with time zones such as Asia/Tokyo.</li>
          <li>
            Some apps cut off links over about 6 KB. The connector says when a link is that long.
            Open it whole, or ask for smaller parts.
          </li>
          <li>A request can be up to 256 KB, and a link up to 200,000 characters.</li>
        </ul>
      ),
    },
    {
      id: 'privacy',
      title: 'Privacy',
      body: (
        <p>
          The connector has no accounts, stores nothing and logs nothing that you send. The{' '}
          <a href={`${pageHref('privacy')}#connector`}>privacy policy</a> has the details, and{' '}
          <a href={pageHref('support')}>support</a> helps if something doesn’t work.
        </p>
      ),
    },
  ],
};

const zh: Text = {
  tab: 'Trip 连接器 · Tupa',
  title: ['从聊天里，', '*装进你的行程*'],
  lead: 'Trip 连接器让 *Claude、ChatGPT 或 Gemini* 把行程、预订和收据交给 Trip。你会拿到*一个链接*，看过里面的内容再保存。',
  parts: [
    {
      id: 'how',
      title: '它怎么工作',
      body: (
        <>
          <p>
            让助手把东西加到 Trip。助手把内容发给连接器，连接器检查后返回一个链接。在 iPhone
            上打开链接，Trip 会显示里面有什么，你同意之前不会保存。
          </p>
          <p>
            如果链接在浏览器里打开，<a href={pageHref('i')}>这个网站</a>
            会显示同样的预览。链接里的内容不会离开你的设备。
          </p>
          <p>
            链接可以在 <a href={TRIP}>iPhone 版 Trip</a> 里打开，也可以在你自己服务器上的 Trip
            里打开。连接器和你的服务器没有关系，也访问不到它。
          </p>
        </>
      ),
    },
    {
      id: 'claude',
      title: '加到 Claude',
      body: (
        <>
          <ol>
            <li>在 claude.ai 或桌面应用里打开 Customize，再打开 Connectors。</li>
            <li>选择 Add custom connector。</li>
            <li>
              名称填 Tupa，地址填 <Url />
              ，不用开启登录。
            </li>
            <li>在聊天里点 + 菜单，在 Connectors 下打开它。</li>
          </ol>
          <p>加好以后，在 Claude 的手机应用里也能用。</p>
        </>
      ),
    },
    {
      id: 'chatgpt',
      title: '加到 ChatGPT',
      body: (
        <>
          <ol>
            <li>在 chatgpt.com 打开 Plugins，点 +，选择 Add custom MCP server。</li>
            <li>
              地址填 <Url />
              ，选择 No authentication。
            </li>
            <li>接受关于自定义服务器的提示，选择 Create as a plugin，然后安装。</li>
            <li>在聊天里用 @ 提到它，说出你要做的事。</li>
          </ol>
          <p>ChatGPT 只在网页版提供这个功能，而且不是每种套餐都有。</p>
        </>
      ),
    },
    {
      id: 'gemini',
      title: '加到 Gemini',
      body: (
        <>
          <ol>
            <li>
              在 gemini.google.com 打开 Settings，再打开 Connected Apps，选择 Add a custom app。
            </li>
            <li>
              地址填 <Url />
              ，点 Next 并按提示操作，不需要登录。
            </li>
            <li>在聊天里输入 @，选择 Tupa。</li>
          </ol>
          <p>
            目前 Google 只向美国的个人账号提供自定义应用，要求使用英文、年满 18 岁并开启聊天记录。在
            Gemini Enterprise 里，管理员可以添加同一个地址。
          </p>
        </>
      ),
    },
    {
      id: 'prompts',
      title: '可以这样说',
      body: (
        <ul className="says">
          <li>帮我安排二月带孩子去圣迭戈的四天，想看鲸鱼，可能去动物园。加到 Tupa。</li>
          <li>这是京都酒店的确认信，加到我 Tupa 里的日本行程。</li>
          <li>把这张收据加到圣迭戈的行程。我付的钱，和 Riley 平分。</li>
          <li>五月要去葡萄牙一周，还没有计划。先把里斯本和辛特拉记成想去的地方。</li>
        </ul>
      ),
    },
    {
      id: 'tools',
      title: '三个工具',
      body: (
        <>
          <dl className="asks">
            <div>
              <dt>
                <code>import_trip</code>
              </dt>
              <dd>
                一个新行程。可以只安排了一半，有还没定哪天的想法、标成“可能”的安排，或者没有日期。
              </dd>
            </div>
            <div>
              <dt>
                <code>add_to_trip</code>
              </dt>
              <dd>给已有行程添加预订、安排或想法。Trip 会更新已经有的内容，不会重复添加。</dd>
            </div>
            <div>
              <dt>
                <code>add_expenses</code>
              </dt>
              <dd>花销，比如来自收据照片。你说明了的话，也包括谁付的钱、怎么分。</dd>
            </div>
          </dl>
          <p>
            每个工具都只生成链接，多试几次也没关系。支持通过 Streamable HTTP 连接远程 MCP
            服务器的助手都能使用。
          </p>
        </>
      ),
    },
    {
      id: 'limits-of-use',
      title: '它不做什么',
      body: (
        <ul>
          <li>它看不到你的行程。保存前，由你在应用里选择加到哪个行程。</li>
          <li>它不保存、不修改、不删除任何内容，只有你可以。</li>
          <li>它不预订、不购买、不付款，也不核对价格。</li>
          <li>它不读收据和邮件。读的是你的助手，可能会出错，所以请看一遍预览。</li>
        </ul>
      ),
    },
    {
      id: 'limits',
      title: '限制',
      body: (
        <ul>
          <li>一个行程最多 90 天、600 项安排和 200 个想法。</li>
          <li>一个链接最多添加 100 项安排或 200 笔花销。</li>
          <li>时间都是当地时间，时区写法如 Asia/Tokyo。</li>
          <li>
            有些应用会截断超过约 6 KB
            的链接。链接太长时连接器会提醒，请打开完整的链接，或让助手分成几部分。
          </li>
          <li>一次请求最大 256 KB，一个链接最长 200,000 个字符。</li>
        </ul>
      ),
    },
    {
      id: 'privacy',
      title: '隐私',
      body: (
        <p>
          连接器没有账号，不保存也不记录你发送的内容。详情见
          <a href={`${pageHref('privacy')}#connector`}>隐私政策</a>，遇到问题请看
          <a href={pageHref('support')}>支持</a>。
        </p>
      ),
    },
  ],
};

export const DOCS: Record<Lang, Text> = { en, zh };

/** Other companies show their own logo next to the steps for their product. */
export const LOGOS: Record<string, typeof Claude> = { claude: Claude, chatgpt: ChatGPT };
