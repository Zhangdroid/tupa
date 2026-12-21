/* Every name, time and amount in the demo is made up. English is the default language. */
import { createContext, useContext } from 'react';

export const LANGUAGES = { en: 'English', zh: '中文' } as const;
export type Lang = keyof typeof LANGUAGES;
type Access = 'trips' | 'mail' | 'photos' | 'bills';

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

export type Copy = {
  nav: {
    label: string;
    home: string;
    agents: string;
    apps: string;
    install: string;
    language: string;
  };
  hero: {
    before: string[];
    title: string[];
    lead: string;
    ask: string;
    open: string;
    close: string;
    sample: string;
    groups: string[];
    questions: { ask: string; answer: string; from: string }[];
  };
  hosts: {
    title: string[];
    lead: string;
    label: string;
    picture: (name: string) => string;
    places: { name: string; note: string }[];
    facts: { title: string; text: string }[];
  };
  agents: {
    title: string;
    lead: string;
    label: string;
    /** The last one means no AI. */
    names: string[];
    rights: (name: string) => string;
    access: Record<Access, string>;
    note: string;
    off: string;
    from: (name: string) => string;
    /** The first rule whose data is allowed gives the answer. */
    talk: { ask: string; rules: { needs: Access; say: string }[]; missing: string }[];
  };
  apps: { title: string[]; lead: string; first: string; rest: string; names: string[] };
  start: { title: string[]; lead: string; prompt: string; copy: string; copied: string };
  footer: string;
};

const en: Copy = {
  nav: {
    label: 'Main',
    home: 'Where it lives',
    agents: 'Your AI',
    apps: 'Apps',
    install: 'Install',
    language: 'Language',
  },
  hero: {
    before: ['Photos in one cloud.', 'Mail in another.', 'Bills in a third.'],
    title: ['Your life,', 'under your', 'own roof.'],
    lead: 'Trips, photos, mail and bills in a family of apps that share one memory, kept on your own server.',
    ask: 'Try a question',
    open: 'Open a brick',
    close: 'Close',
    sample: 'Everything in this scene is a made-up example',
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
  hosts: {
    title: ['Your data is yours.', 'So is its address.'],
    lead: 'Tupa keeps nothing for you. Pick a place you trust, and move out whenever you like.',
    label: 'Where Tupa runs',
    picture: (name) => `${name}, with a lit door inside`,
    places: [
      { name: 'Your computer', note: 'Mac, Windows or Linux. One command starts it.' },
      { name: 'A NAS at home', note: 'Runs in Docker, on a box you own.' },
      { name: 'A cloud server', note: 'Rent a small one from anyone and reach it from anywhere.' },
      { name: 'Cloudflare', note: 'No machine to look after. It runs in your own account.' },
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
        title: 'No paywall at book 51',
        text: 'Every feature is included and nothing is sold by the item. You only pay for your own server.',
      },
    ],
  },
  agents: {
    title: 'Choose your AI. Decide what it sees.',
    lead: 'Bring the assistant you already use, or run a model at home. It starts with access to nothing and reads only what you switch on.',
    label: 'Choose an AI',
    names: ['Claude', 'ChatGPT', 'Local model', 'No AI'],
    rights: (name) => `What ${name} can see`,
    access: { trips: 'Trips', mail: 'Mail', photos: 'Photos', bills: 'Bills' },
    note: 'Every read is logged. Take access back at any time.',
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
        rules: [{ needs: 'bills', say: '¥9,000. You paid ¥12,000 for four people.' }],
        missing: 'I can’t see your bills, so I don’t know.',
      },
      {
        ask: 'What did I photograph that day?',
        rules: [{ needs: 'photos', say: 'A pagoda at dusk, with the sun setting beside it.' }],
        missing: 'I can’t see your photos, so I don’t know.',
      },
    ],
  },
  apps: {
    title: ['One window lit.', 'A hundred to go.'],
    lead: 'Each window is an app. They work alike and share one memory, so a new app knows you from the day it moves in.',
    first: 'Trip is being built now.',
    rest: 'The other names are ideas we have not started. You can also ask your AI to build one just for you on the same foundation.',
    names: (
      'Trip Calendar Mail Photos Money Fitness Books Notes Recipes Tasks Habits Journal ' +
      'Music Movies Podcasts Read_later Lists Shopping Wardrobe Plants Pets Sleep Water Weight ' +
      'Medicine Checkups Calm Running Cycling Hiking Swimming Yoga Piano Guitar Drawing Planner ' +
      'Words Courses Papers Exams Focus Timer Goals Reviews Résumé Interviews Contracts Invoices ' +
      'Claims Plans Budget Savings Insurance IDs Passwords Warranty Devices Storage Moving Remodel ' +
      'Utilities Trash_day Parcels Parking Fuel Car_care Metro Flights Visas Packing Currency Maps ' +
      'Dining Coffee Wine Tea Baking Fridge Takeout Allergies Kids Growth Homework Vaccines ' +
      'Family Birthdays Gifts Parties Wedding Split Polls Cards Contacts Letters Postcards Quotes ' +
      'Dreams Ideas Bookmarks Clipboard Voice Scanner Files Albums Figures Records Matches Birds'
    )
      .split(' ')
      .map((name) => name.replace('_', ' ')),
  },
  start: {
    title: ['Hand this to', 'your AI.'],
    lead: 'It asks a few simple questions, then sets everything up. Keep your keys out of the chat, and create the first account yourself.',
    prompt:
      'Set up Tupa for me. Read AGENTS.md, ask where I want it to run and whether I want local AI, hosted AI or neither. Tell me which permissions and secret names are needed. Show me the setup plan. Verify the service and leave the first account for me to create.',
    copy: 'Copy',
    copied: 'Copied',
  },
  footer: 'The source is being prepared for release. You can install it once it is open.',
};

const zh: Copy = {
  nav: {
    label: '主导航',
    home: '放在哪',
    agents: '选 AI',
    apps: '应用',
    install: '安装',
    language: '语言',
  },
  hero: {
    before: ['照片在一个云里，', '邮件在另一个，', '账单又在第三个。'],
    title: ['你的生活，', '住进自己的家。'],
    lead: '旅行、照片、邮件、账单，一套应用共用一份记忆，存在你自己的服务器上。',
    ask: '试着问一句',
    open: '翻开一块砖',
    close: '收起',
    sample: '画面里的内容和问答都是示例',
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
  hosts: {
    title: ['数据在你手里，', '放哪由你选。'],
    lead: 'Tupa 不替你保管任何东西。选一个你信得过的地方，以后也可以搬家。',
    label: 'Tupa 放在哪里',
    picture: (name) => `${name}，里面有一扇亮着灯的门`,
    places: [
      { name: '自己的电脑', note: 'Mac、Windows 或 Linux，一条命令就能跑起来。' },
      { name: '家里的 NAS', note: '用 Docker 运行，机器是你自己的。' },
      { name: '云服务器', note: '租一台任意品牌的小主机，出门在外也能连。' },
      { name: 'Cloudflare', note: '不用管机器，运行在你自己的账号里。' },
    ],
    facts: [
      { title: '整份带走', text: '换地方时，记录和原始文件一起导出，搬到新家接着用。' },
      { title: '断网也能用', text: '先存在手机和电脑上，联网后再同步。' },
      { title: '第 51 本书不用付费', text: '所有功能都在，不按数量收费。你只付自己的服务器费用。' },
    ],
  },
  agents: {
    title: 'AI 也由你选，能看什么你说了算。',
    lead: '带上你常用的 AI，或者让模型只在自己家里跑。它默认什么都看不到，你打开哪一项，它才读哪一项。',
    label: '选择 AI',
    names: ['Claude', 'ChatGPT', '本地模型', '先不用'],
    rights: (name) => `${name} 能看什么`,
    access: { trips: '行程', mail: '邮件', photos: '照片', bills: '账单' },
    note: '每次读取都有记录，随时能收回。',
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
        rules: [{ needs: 'bills', say: '¥9,000。你付了 ¥12,000，四个人平分。' }],
        missing: '我看不到账单，所以不知道。',
      },
      {
        ask: '那天我拍了什么？',
        rules: [{ needs: 'photos', say: '傍晚的塔，太阳正好落在旁边。' }],
        missing: '我看不到照片，所以不知道。',
      },
    ],
  },
  apps: {
    title: ['先亮一扇窗，', '再亮一百扇。'],
    lead: '每扇窗是一个应用。它们用起来像一家人，也共用同一份记忆，所以新应用搬进来的第一天，就认识你了。',
    first: 'Trip 正在做。',
    rest: '其他名字是我们想做的，还没开始。你也可以让 AI 照着同一套基础，做一个只给自己用的。',
    names: (
      'Trip 日历 邮件 照片 记账 健身 书单 笔记 菜谱 待办 习惯 日记 ' +
      '音乐 电影 播客 稍后读 清单 购物 衣橱 植物 宠物 睡眠 喝水 体重 ' +
      '用药 体检 冥想 跑步 骑行 登山 游泳 瑜伽 钢琴 吉他 画画 手帐 ' +
      '单词 课程 论文 考试 专注 番茄钟 目标 复盘 简历 面试 合同 发票 ' +
      '报销 订阅 预算 存款 保险 证件 密码 保修 家电 收纳 搬家 装修 ' +
      '水电 垃圾日 快递 停车 油耗 保养 地铁 航班 签证 行李 汇率 地图 ' +
      '餐厅 咖啡 品酒 茶 烘焙 冰箱 外卖 过敏 孩子 成长 作业 疫苗 ' +
      '家谱 生日 礼物 聚会 婚礼 分摊 投票 名片 联系人 信件 明信片 语录 ' +
      '梦境 灵感 书签 剪贴板 录音 扫描 文件 相册 手办 唱片 球赛 观鸟'
    ).split(' '),
  },
  start: {
    title: ['把这段话交给', '你的 AI。'],
    lead: '它会问你几个简单的问题，然后替你装好。密钥不要发在聊天里，第一个账号由你自己创建。',
    prompt:
      '帮我安装 Tupa。先读 AGENTS.md，问我想装在哪里，要用本地 AI、云端 AI 还是都不用。告诉我需要哪些权限和密钥名称，给我看安装计划，等我同意再动手。装好后验证服务，第一个账号留给我自己创建。',
    copy: '复制',
    copied: '已复制',
  },
  footer: '代码正在为开源做准备，开放后就可以安装。',
};

export const COPY: Record<Lang, Copy> = { en, zh };
export const LangContext = createContext<Lang>('en');
export const useLang = () => useContext(LangContext);
export const useCopy = () => COPY[useLang()];
