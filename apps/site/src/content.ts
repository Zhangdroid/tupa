/* Every name, time and amount in the demo is made up. English is the default language. */
import { createContext, useContext } from 'react';

export type Lang = 'en' | 'zh';
export type Access = 'trips' | 'mail' | 'photos' | 'bills';

/** Which memories belong together. The numbers follow the drawings in scene/atlas.ts. */
export const GROUPS = [
  [0, 1, 2, 3, 4, 5, 7],
  [6, 13, 9, 8],
  [11, 12, 14],
  [10, 15],
];
export const ACCESS: Access[] = ['trips', 'mail', 'photos', 'bills'];
/** The memory behind each question on the first screen. */
export const SOURCES = [2, 3, 7];

/** Words between asterisks carry the point of their sentence. `Words` makes them stand out. */
export type Copy = {
  nav: {
    label: string;
    home: string;
    agents: string;
    apps: string;
    install: string;
    docs: string;
  };
  /** Leads to the demo, wherever it stands. */
  demo: string;
  hero: {
    before: string[];
    title: string[];
    lead: string;
    ask: string;
    open: string;
    close: string;
    groups: string[];
    questions: { ask: string; answer: string; from: string }[];
  };
  what: {
    title: string[];
    lead: string;
    /** What the two screens show, for people who can't see them. */
    pictures: string[];
    /** The app, the server and the AI. */
    parts: { name: string; text: string }[];
  };
  hosts: {
    title: string[];
    lead: string;
    label: string;
    picture: (name: string) => string;
    places: { name: string; note: string; address: string }[];
    address: string;
    facts: { title: string; text: string }[];
  };
  agents: {
    title: string[];
    lead: string;
    label: string;
    /** The last one means no AI. */
    names: string[];
    rights: () => string;
    access: Record<Access, string>;
    note: string;
    /** Inside Tupa there are no doors. */
    noteInside: string;
    open: string;
    shut: string;
    /** On the button that opens a door from the talk. */
    unlock: (name: string) => string;
    off: string;
    from: (name: string) => string;
    /** The first rule whose data is allowed gives the answer. */
    talk: {
      ask: string;
      /** `shows` is the memory beside the answer, if it is not the usual one behind that door. */
      rules: { needs: Access; say: string; shows?: number }[];
      missing: string;
      /** The answer is a suggestion. It is written only after a press on `add`. */
      write?: { add: string; done: string; undo: string };
    }[];
  };
  apps: {
    title: string[];
    lead: string;
    /** Leads to the page with all apps. */
    all: string;
    first: string;
    rest: string;
    wall: string;
    /** In the order of `APPS` in scene/icons.ts. */
    names: string[];
  };
  start: {
    title: string[];
    lead: string;
    to: string;
    prompt: string;
    copy: string;
    copied: string;
    /** Leads to the page Install, which tells what happens then. */
    more: string;
    picture: string;
  };
  footer: {
    line: string[];
    source: string;
    explore: string;
    more: string;
    developers: string;
    support: string;
    privacy: string;
    terms: string;
    top: string;
  };
};

const en: Copy = {
  nav: {
    label: 'Main',
    home: 'Data',
    agents: 'AI',
    apps: 'Apps',
    install: 'Install',
    docs: 'Docs',
  },
  demo: 'Try the demo',
  hero: {
    before: ['Your stuff,', 'scattered across', '*other people’s apps.*'],
    title: ['Your stuff,', 'under *your*', '*own roof.*'],
    lead: 'Tupa is *one place you own*, for all your apps and your AI. It runs on *your own server*.',
    ask: 'Try a question',
    open: 'Show me a memory',
    close: 'Close',
    groups: [
      'Those days in Kyoto. The photo, boarding pass, email and bill came from different apps, but they are one memory.',
      'A weekend by the sea. The photos, the run and the book from the train, all together.',
      'A day at home. The recipe, the cat and the electricity bill, all still here.',
      'The night of the concert. You still have the ticket, and the photo from the walk home.',
    ],
    questions: [
      {
        ask: 'When is check-in?',
        answer: '3:00 PM',
        from: 'April 5, from the hotel’s confirmation email',
      },
      {
        ask: 'Who owes me for dinner?',
        answer: 'Sam, ¥3,000',
        from: '¥12,000 split four ways, from the dinner bill',
      },
      {
        ask: 'First cherry blossoms?',
        answer: 'March 28',
        from: 'From your first blossom photo last year',
      },
    ],
  },
  what: {
    title: ['*Apps* on your phone.', '*Everything* on your server.'],
    lead: 'Use Trip like any other app. What you add is kept on *your own server*, where your *next app* and your *AI* find it too.',
    pictures: [
      'A day of a trip to Kyoto in the app Trip, with coffee just added',
      'The assistant names the new plan when someone asks about tomorrow afternoon',
    ],
    parts: [
      {
        name: 'Your apps',
        text: 'Trip is ready. It plans the days and splits the bill. More apps will follow.',
      },
      {
        name: 'Your server',
        text: 'A computer, a small box at home or a rented server. Everything is kept here.',
      },
      {
        name: 'Your AI',
        text: 'It already knows the trip. In the app, it asks before it saves anything.',
      },
    ],
  },
  hosts: {
    title: ['*Your data* lives', 'where *you choose.*'],
    lead: 'Tupa *keeps nothing* for you. Pick *a place you trust*, and move out whenever you like.',
    label: 'Where Tupa runs',
    address: 'Example address',
    picture: (name) => `${name}, with a lit door inside`,
    places: [
      {
        name: 'Your computer',
        note: 'Mac, Windows or Linux. One command starts it.',
        address: 'localhost:8787',
      },
      { name: 'A NAS at home', note: 'Runs in Docker, on a box you own.', address: 'nas.local' },
      {
        name: 'A cloud server',
        note: 'Rent a small one from anyone and reach it from anywhere.',
        address: 'home.example.com',
      },
      {
        name: 'Cloudflare',
        note: 'No machine to look after. It runs in your own account.',
        address: 'tupa.you.workers.dev',
      },
    ],
    facts: [
      {
        title: 'Take it all with you',
        text: 'Export every record and original file together, then carry on at the new place.',
      },
      {
        title: 'Works offline',
        text: 'Changes are saved on your device first and sync when you are back online.',
      },
      {
        title: 'No locked rooms',
        text: 'Every feature is included and nothing is sold by the item. You only pay for your own server.',
      },
    ],
  },
  agents: {
    title: ['Choose *your AI.*', 'Decide *what it may do.*'],
    lead: 'Claude and ChatGPT see only what is behind the doors you open. Or ask *inside any Tupa app*, with your own key or your own model. There, *nothing is saved before you agree*.',
    label: 'Where you ask',
    names: ['Claude', 'ChatGPT', 'In Tupa', 'No AI'],
    rights: () => 'What the AI can see',
    access: { trips: 'Trips', mail: 'Mail', photos: 'Photos', bills: 'Bills' },
    note: 'We tell Claude and ChatGPT to show you a list before they save. You can undo it all at once.',
    noteInside: 'It reads what you keep in Tupa and writes nothing before you agree.',
    open: 'Open',
    shut: 'Closed',
    unlock: (name) => `Open ${name.toLowerCase()}`,
    off: 'AI is off. Search and your apps still work.',
    from: (name) => `From ${name.toLowerCase()}`,
    talk: [
      {
        ask: 'Where are we staying, and when can we check in?',
        rules: [
          { needs: 'mail', say: 'Kamo River Inn, any time after 3:00 PM.' },
          { needs: 'trips', say: 'Kamo River Inn. The plan does not say when check-in opens.' },
        ],
        missing: 'I can’t see your trips or mail, so I don’t know.',
      },
      {
        ask: 'How much should I get back for dinner?',
        rules: [
          { needs: 'bills', say: '¥9,000. You paid ¥12,000 for four people.' },
          {
            needs: 'photos',
            say: 'About ¥9,000. A photo of the receipt says ¥12,000 for four.',
            shows: 3,
          },
        ],
        missing: 'I can’t see your bills or photos, so I don’t know.',
      },
      {
        ask: 'We talked about Nara. Put it in our trip.',
        rules: [
          {
            needs: 'trips',
            say: 'Sunday: the deer park at 9:30, lunch at noon, Todai-ji at 1:30.',
          },
        ],
        missing: 'I can’t open your trips, so I can’t add it.',
        write: { add: 'Add to Trip', done: 'Nara is in your trip for Sunday.', undo: 'Undo' },
      },
    ],
  },
  apps: {
    title: ['*One window* lit.', '*A hundred* to go.'],
    lead: 'Each window is an app. They work alike and share *one memory*, so a new app *knows you* from the day it moves in.',
    all: 'Where each app runs',
    first: 'Trip works today.',
    rest: 'The others are ideas, and there are many more. You can also ask your AI to build one just for you on the same foundation.',
    wall: 'Apps we would like to build',
    names:
      'Trip Calendar Mail Photos Money Fitness Books Notes Recipes Music Movies Wardrobe Plants Pets Sleep Medicine Running Cycling Piano Drawing Focus Passwords Parcels Car Coffee Wine Baking Kids Gifts Weather'.split(
        ' ',
      ),
  },
  start: {
    title: ['Hand this to', '*your AI.*'],
    lead: 'It asks *a few simple questions*, then *sets everything up*. Keep your keys out of the chat, and create the first account yourself.',
    prompt: 'Set up Tupa for me. Follow https://tupa.one/setup.md',
    copy: 'Copy',
    copied: 'Copied',
    to: 'To my AI',
    more: 'See how it goes, and where Tupa can live',
    picture: 'A letter on its way into a lit door',
  },
  footer: {
    line: ['Your stuff,', 'under *your own roof.*'],
    source: 'Tupa is open source. Read it, change it and run it yourself.',
    explore: 'Explore',
    more: 'More',
    developers: 'Developers',
    support: 'Support',
    privacy: 'Privacy',
    terms: 'Terms',
    top: 'Back to the top',
  },
};

const zh: Copy = {
  nav: {
    label: '主导航',
    home: '数据',
    agents: '选 AI',
    apps: '应用',
    install: '安装',
    docs: '文档',
  },
  demo: '先试试演示',
  hero: {
    before: ['你的东西，', '散落在*别人的应用里。*'],
    title: ['你的东西，', '住进*自己的家。*'],
    lead: 'Tupa 是*属于你自己的地方*，应用和 AI 共用同一份数据，就装在*你自己的服务器*上。',
    ask: '试着问一句',
    open: '翻一段记忆',
    close: '收起',
    groups: [
      '京都那几天。照片、登机牌、邮件和账单来自不同的应用，却是同一段记忆。',
      '海边的周末。拍的照片、跑的步、路上读的书，都在一起。',
      '在家的一天。菜谱、猫和电费单，一样都没丢。',
      '演出那晚。票根还在，散场后的照片也在。',
    ],
    questions: [
      { ask: '几点能入住？', answer: '下午 3 点', from: '4 月 5 日，来自酒店的确认邮件' },
      {
        ask: '晚饭谁还没还我钱？',
        answer: '小林 ¥3,000',
        from: '四个人平分 ¥12,000，来自晚饭的账单',
      },
      { ask: '去年樱花哪天开的？', answer: '3 月 28 日', from: '来自你去年拍的第一张樱花照片' },
    ],
  },
  what: {
    title: ['*应用*照常用，', '*数据*归你管。'],
    lead: '旅行和平常的应用一样用。你记下的一切都存在*你自己的服务器*上，*下一个应用*和*你的 AI* 也能接着用。',
    pictures: [
      '旅行应用里京都之行的一天，刚加了一条喝咖啡',
      '有人问明天下午的安排，助手说出了刚加的那一条',
    ],
    parts: [
      { name: '你的应用', text: '旅行已经能用了，排行程、分账单都行。更多应用会陆续加入。' },
      { name: '你的服务器', text: '一台电脑、家里的小盒子，或者租来的服务器。东西都存在这里。' },
      { name: '你的 AI', text: '它已经知道这趟旅行。在应用里，你同意之前它什么都不会保存。' },
    ],
  },
  hosts: {
    title: ['*数据*在你手里，', '*放哪*由你选。'],
    lead: 'Tupa *不替你保管*任何东西。选一个*你信得过的地方*，以后也可以搬家。',
    label: 'Tupa 放在哪里',
    address: '示例地址',
    picture: (name) => `${name}，里面有一扇亮着灯的门`,
    places: [
      {
        name: '自己的电脑',
        note: 'Mac、Windows 或 Linux，一条命令就能跑起来。',
        address: 'localhost:8787',
      },
      { name: '家里的 NAS', note: '用 Docker 运行，机器是你自己的。', address: 'nas.local' },
      {
        name: '云服务器',
        note: '租一台任意品牌的小主机，出门在外也能连。',
        address: 'home.example.com',
      },
      {
        name: 'Cloudflare',
        note: '不用管机器，运行在你自己的账号里。',
        address: 'tupa.you.workers.dev',
      },
    ],
    facts: [
      { title: '整份带走', text: '换地方时，记录和原始文件一起导出，搬到新家接着用。' },
      { title: '断网也能用', text: '先存在手机和电脑上，联网后再同步。' },
      { title: '没有上锁的房间', text: '所有功能都能用，也不按数量收费。你只付自己的服务器费用。' },
    ],
  },
  agents: {
    title: ['*AI* 也由你选，', '*能做什么*你说了算。'],
    lead: 'Claude 和 ChatGPT 只看得到你打开的那几扇门。也可以*在任何一个 Tupa 应用里*直接问，用你自己的密钥或自己的模型，*你同意之前什么都不会保存*。',
    label: '在哪里问',
    names: ['Claude', 'ChatGPT', 'Tupa 里', '先不用'],
    rights: () => 'AI 能看什么',
    access: { trips: '行程', mail: '邮件', photos: '照片', bills: '账单' },
    note: 'Tupa 要求它先列给你看再保存，保存之后也能一次全部撤销。',
    noteInside: '在 Tupa 里，它能读你存在这里的内容。你同意之前，还是什么都不会写入。',
    open: '开着',
    shut: '关着',
    unlock: (name) => `打开${name}`,
    off: 'AI 已关闭。搜索和应用照常能用。',
    from: (name) => `来自${name}`,
    talk: [
      {
        ask: '京都第一晚住哪，几点能入住？',
        rules: [
          { needs: 'mail', say: '鸭川旅馆，下午 3 点后可以入住。' },
          { needs: 'trips', say: '行程里写着住鸭川旅馆，没写几点能入住。' },
        ],
        missing: '我看不到行程和邮件，所以不知道。',
      },
      {
        ask: '那天的晚饭，我该收回多少钱？',
        rules: [
          { needs: 'bills', say: '¥9,000。你付了 ¥12,000，四个人平分。' },
          { needs: 'photos', say: '大约 ¥9,000。收据照片上写着四个人 ¥12,000。', shows: 3 },
        ],
        missing: '我看不到账单和照片，所以不知道。',
      },
      {
        ask: '刚才聊的奈良，帮我放进行程。',
        rules: [{ needs: 'trips', say: '周日：9:30 看小鹿，中午吃饭，13:30 去东大寺。' }],
        missing: '我打不开行程，所以没法添加。',
        write: { add: '加到 Trip', done: '奈良已经放进周日的行程。', undo: '撤销' },
      },
    ],
  },
  apps: {
    title: ['先亮*一扇窗*，', '再亮*一百扇*。'],
    lead: '每扇窗是一个应用。它们用起来像一家人，也共用*同一份记忆*，所以新应用搬进来的第一天，就*认识你*了。',
    all: '各应用在哪儿能用',
    first: 'Trip 已经能用了。',
    rest: '其他是我们想做的，还没开始，后面还有很多。你也可以让 AI 照着同一套基础，做一个只给自己用的。',
    wall: '我们想做的应用',
    names:
      'Trip 日历 邮件 照片 记账 健身 书单 笔记 菜谱 音乐 电影 衣橱 植物 宠物 睡眠 用药 跑步 骑行 钢琴 画画 专注 密码 快递 养车 咖啡 品酒 烘焙 孩子 礼物 天气'.split(
        ' ',
      ),
  },
  start: {
    title: ['把这段话交给', '*你的 AI。*'],
    lead: '它会问你*几个简单的问题*，然后*替你装好*。密钥不要发在聊天里，第一个账号由你自己创建。',
    prompt: '帮我安装 Tupa，照着 https://tupa.one/setup.md 做。',
    copy: '复制',
    copied: '已复制',
    to: '写给我的 AI',
    more: '看看怎么装，能放在哪里',
    picture: '一封信正要送进亮着灯的门',
  },
  footer: {
    line: ['你的东西，', '住进*自己的家。*'],
    source: 'Tupa 是开源的，可以看，可以改，也可以自己运行。',
    explore: '看看',
    more: '更多',
    developers: '开发者',
    support: '支持',
    privacy: '隐私',
    terms: '条款',
    top: '回到顶部',
  },
};

export const COPY: Record<Lang, Copy> = { en, zh };
export const LangContext = createContext<Lang>('en');
export const useLang = () => useContext(LangContext);
export const useCopy = () => COPY[useLang()];
