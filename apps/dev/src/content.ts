import { createContext, use } from 'react';

export type Lang = 'en' | 'zh';

/** English, unless the browser asks for Chinese first. */
export const spoken = (): Lang => {
  const known = navigator.languages.map((tag) => tag.slice(0, 2).toLowerCase());
  return known.find((tag) => tag === 'en' || tag === 'zh') === 'zh' ? 'zh' : 'en';
};

const en = {
  name: 'Tupa for developers',
  nav: {
    label: 'Pages',
    overview: 'Home',
    features: 'Features',
    screens: 'Screens',
    coverage: 'Coverage',
    guides: 'Guides',
  },
  loading: 'Loading',
  none: 'No run has been published yet.',
  offline: 'The results could not be loaded. Try again in a moment.',
  lost: { title: 'This page *does not exist*', home: 'Go to the first page' },
  home: {
    title: ['Tested *on film*'],
    lead: 'A computer uses Tupa *as a person would*, and films it. Watch what it does, and see what the last run found.',
    good: 'All checks passed',
    bad: 'Something failed',
    facts: { films: 'features filmed', lines: 'of the code run by tests', checks: 'checks passed' },
    how: 'How it is *tested*',
    howLead: 'What each check proves, and how long the last one took.',
    built: 'How it is *built*',
    builtLead:
      'Every app talks to *one server that you own*. The host, the storage and the AI can each be replaced.',
    architecture:
      'Apps connect through the HTTP API or SDK, AI agents through MCP and guests by invitation. Tupa checks every request before it reaches records, files, search and sync. On the other side are the database, file storage and optional AI models.',
    start: 'Start here',
    runs: 'All runs',
    watch: 'All features',
  },
  features: {
    title: 'What Tupa can do, *and the proof*',
    lead: 'Each feature is written down as the steps of a person. *Watch it*, or play it on your own computer.',
    open: 'No film yet',
    without: 'Not played in this run',
    count: (filmed: number, all: number) => `${filmed} of ${all} have a film`,
  },
  flow: {
    steps: 'Steps',
    filmed: (when: string) => `Filmed ${when}`,
    play: 'Play it yourself',
    source: 'The steps as a file',
    before: 'Earlier runs',
    server: 'This one starts a real server of its own.',
    noFilm: 'There is no film of this feature yet.',
    failed: 'This run failed.',
    phone: 'Platform',
  },
  screens: {
    title: 'Every screen, *light and dark*',
    lead: 'Taken with made-up data in the last run. Words that are cut off, overlap or are *hard to read* fail the check.',
    size: 'Size',
    phone: 'Phone',
    laptop: 'Laptop',
    scheme: 'Colors',
    light: 'Light',
    dark: 'Dark',
    none: 'No pictures have been published yet.',
  },
  coverage: {
    title: 'How much code *the tests run*',
    lead: 'The share of lines that unit and integration tests run. *Films and protocol tests are not counted*, so screens have more tests than their number says.',
    groups: {
      server: 'Server',
      packages: 'Packages',
      apps: 'Apps',
      design: 'Design base',
    } as Record<string, string>,
    lines: (covered: string, all: string) => `${covered} of ${all} lines`,
    none: 'No numbers have been published yet.',
  },
  runs: {
    title: 'Every *run*',
    lead: 'Runs of GitHub start *by themselves*. Others come from the computer of a developer.',
    github: 'GitHub Actions',
    computer: 'A developer’s computer',
    onGithub: 'on GitHub Actions',
    onComputer: 'on a developer’s computer',
    unfinished: 'Unfinished work',
    passed: 'Passed',
    failed: 'Failed',
    films: (n: number) => (n === 1 ? '1 film' : `${n} films`),
  },
  run: {
    checks: 'Checks',
    films: 'Films',
    commit: 'Commit',
    where: 'Ran on',
    took: 'Took',
    skipped: 'Not run',
    log: 'Open the log on GitHub',
  },
  guides: {
    title: 'How Tupa *works inside*',
    lead: 'The technical guides of the repository, *as they are today*. To learn how to use Tupa, read the docs on tupa.one.',
    all: 'All guides',
    here: 'On this page',
    source: 'Read or change it on GitHub',
  },
  foot: {
    source: 'Source',
    site: 'tupa.one',
    demo: 'Try the demo',
    line: 'Everything here uses made-up data.',
  },
};
export type Copy = typeof en;

const zh: Copy = {
  name: 'Tupa 开发者站',
  nav: {
    label: '页面',
    overview: '总览',
    features: '功能',
    screens: '屏幕',
    coverage: '覆盖率',
    guides: '指南',
  },
  loading: '正在加载',
  none: '还没有发布过测试结果。',
  offline: '没能读到测试结果，请稍后再试。',
  lost: { title: '*没有*这个页面', home: '回到总览' },
  home: {
    title: ['Tupa 的测试，*录给你看*'],
    lead: '电脑*像人一样*使用 Tupa，同时录像。这里能看到它做了什么，以及最近一次的结果。',
    good: '全部检查通过',
    bad: '有检查没通过',
    facts: { films: '个功能有录像', lines: '的代码被测试跑过', checks: '项检查通过' },
    how: '怎么*测试*',
    howLead: '每项检查证明什么，最近一次用了多久。',
    built: '怎么*搭建*',
    builtLead: '所有应用都连到*你自己的一台服务器*。主机、存储和 AI 都可以各自更换。',
    architecture:
      '应用通过 HTTP 接口或 SDK 连接，AI 助手通过 MCP 连接，客人凭邀请进入。每个请求都先经过 Tupa 检查，才能到达记录、文件、搜索和同步。另一边是数据库、文件存储和可选的 AI 模型。',
    start: '从这里开始',
    runs: '全部运行记录',
    watch: '全部功能',
  },
  features: {
    title: 'Tupa 能做什么，*眼见为实*',
    lead: '每个功能都写成人的操作步骤。可以*直接看录像*，也可以在自己的电脑上重放。',
    open: '还没有录像',
    without: '这次没有跑',
    count: (filmed, all) => `${all} 个功能，${filmed} 个有录像`,
  },
  flow: {
    steps: '步骤',
    filmed: (when) => `${when}录制`,
    play: '自己跑一遍',
    source: '步骤文件',
    before: '之前的结果',
    server: '这一条会启动一台真的服务器。',
    noFilm: '这个功能还没有录像。',
    failed: '这次没有通过。',
    phone: '平台',
  },
  screens: {
    title: '每个屏幕，*浅色和深色*',
    lead: '最近一次运行时用示例数据截的图。文字被截断、重叠或者*看不清*，检查就不通过。',
    size: '尺寸',
    phone: '手机',
    laptop: '电脑',
    scheme: '颜色',
    light: '浅色',
    dark: '深色',
    none: '还没有发布过截图。',
  },
  coverage: {
    title: '测试*跑过多少代码*',
    lead: '单元测试和集成测试跑过的代码行比例。*录像和协议测试不算在内*，所以界面部分实际测得比数字更多。',
    groups: { server: '服务器', packages: '共用包', apps: '应用', design: '设计基座' },
    lines: (covered, all) => `${all} 行里的 ${covered} 行`,
    none: '还没有发布过覆盖率。',
  },
  runs: {
    title: '每一次*运行*',
    lead: 'GitHub 上的会*自动*开始，其他的来自开发者自己的电脑。',
    github: 'GitHub Actions',
    computer: '开发者的电脑',
    onGithub: '在 GitHub Actions 上',
    onComputer: '在开发者的电脑上',
    unfinished: '未完成的改动',
    passed: '通过',
    failed: '没通过',
    films: (n) => `${n} 段录像`,
  },
  run: {
    checks: '检查',
    films: '录像',
    commit: '提交',
    where: '在哪里跑',
    took: '用时',
    skipped: '没有跑',
    log: '在 GitHub 上看日志',
  },
  guides: {
    title: 'Tupa *内部怎么运作*',
    lead: '仓库里的技术指南，*和现在的代码一致*，只有英文。想知道怎么使用 Tupa，请看 tupa.one 上的文档。',
    all: '全部指南',
    here: '本页内容',
    source: '在 GitHub 上查看或修改',
  },
  foot: { source: '代码', site: 'tupa.one', demo: '试用演示', line: '这里的内容全部是示例数据。' },
};

export const COPY = { en, zh };
export const LangContext = createContext<Lang>('en');
export const useLang = () => use(LangContext);
export const useCopy = () => COPY[use(LangContext)];

/** What a check proves. The names are those of scripts/verify/changes.mjs. */
export const CHECKS: Record<string, Record<Lang, string>> = {
  'Format, lint and types': {
    en: 'The code has one style, and its types fit together.',
    zh: '代码风格统一，类型都对得上。',
  },
  'Build the server': {
    en: 'The server becomes one file that runs anywhere.',
    zh: '服务器能打包成一个到处能跑的文件。',
  },
  'Backend tests': {
    en: 'Records, sync, sign-in, sharing and search do what they promise.',
    zh: '记录、同步、登录、共享和搜索都按承诺工作。',
  },
  'Contract on Node.js and Workers': {
    en: 'The same protocol tests pass on your own computer and on Cloudflare.',
    zh: '同一套协议测试在自己的电脑和 Cloudflare 上都通过。',
  },
  'Contract on Workers with S3 files': {
    en: 'They still pass when files lie with another provider.',
    zh: '文件放在另一家服务商时也一样通过。',
  },
  'Older contract releases': {
    en: 'Apps made for an earlier version keep working.',
    zh: '为旧版本做的应用照样能用。',
  },
  Container: {
    en: 'The Docker setup installs, starts and answers.',
    zh: 'Docker 方式能装好、启动并正常应答。',
  },
  'Move from Workers to Node.js': {
    en: 'Everything moves from the cloud to your own computer, byte for byte.',
    zh: '全部数据能从云端搬到自己的电脑，一个字节都不差。',
  },
  'Move from Workers with S3 files': {
    en: 'The same move, with the files in S3.',
    zh: '文件放在 S3 时，同样能搬走。',
  },
  'Recover D1 and R2': {
    en: 'A lost Cloudflare installation comes back from its backup.',
    zh: 'Cloudflare 上的数据丢了，能从备份恢复。',
  },
  'Recover and upgrade an older server': {
    en: 'A backup of an older version can be restored and upgraded.',
    zh: '旧版本的备份能恢复，也能升级。',
  },
  'Operator tools': {
    en: 'Backup, export, diagnosis and upgrade tools work.',
    zh: '备份、导出、诊断和升级工具都能用。',
  },
  'Encrypted backups and PDF text': {
    en: 'Backups are encrypted and can be read again, and text in PDFs is found.',
    zh: '备份经过加密并且能读回来，PDF 里的文字能搜到。',
  },
  'Install the last commit from scratch': {
    en: 'A new computer can install it from nothing.',
    zh: '一台新电脑能从零装好。',
  },
  'Adapters and small runners': {
    en: 'Storage, search and job adapters follow the same rules.',
    zh: '存储、搜索和任务的适配器遵守同样的规则。',
  },
  'Edits from an older SDK': {
    en: 'An app that was not updated does not damage newer data.',
    zh: '没更新的应用不会弄坏新数据。',
  },
  'Frontend tests': {
    en: 'Days, money, currencies, languages and forms add up.',
    zh: '日期、金额、货币、语言和表单都算得对。',
  },
  'Build the web apps and website': {
    en: 'Every web app and the website build.',
    zh: '所有网页应用和官网都能构建。',
  },
  'Every screen in every size': {
    en: 'No word is cut off or hard to read, on six sizes from a small phone to a very large screen.',
    zh: '从小手机到超大屏的六种尺寸，没有文字被截断或看不清。',
  },
  'Every flow in a browser': {
    en: 'Each feature works from beginning to end. The films show it.',
    zh: '每个功能都能从头用到尾，录像里能看到。',
  },
  'Every button once': { en: 'No button does nothing.', zh: '没有按了没反应的按钮。' },
  'From page to page on the website': {
    en: 'Nothing flashes when you go through the website.',
    zh: '在官网各页之间切换不会闪。',
  },
  'Trip for Android': {
    en: 'The Android app builds and its tests pass.',
    zh: '安卓应用能构建，测试通过。',
  },
};

/** Such as "2 hours ago". */
export const ago = (lang: Lang, at: string, now = Date.now()) => {
  const format = new Intl.RelativeTimeFormat(lang === 'zh' ? 'zh-Hans' : 'en', { numeric: 'auto' });
  const minutes = Math.round((Date.parse(at) - now) / 60_000);
  if (minutes > -60) return format.format(Math.min(-1, minutes), 'minute');
  if (minutes > -60 * 36) return format.format(Math.round(minutes / 60), 'hour');
  return format.format(Math.round(minutes / 60 / 24), 'day');
};
export const lasted = (lang: Lang, seconds: number) => {
  const [minutes, rest] = [Math.floor(seconds / 60), Math.round(seconds % 60)];
  if (lang === 'zh') return minutes ? `${minutes} 分${rest ? ` ${rest} 秒` : '钟'}` : `${rest} 秒`;
  return minutes ? `${minutes} min${rest ? ` ${rest} s` : ''}` : `${rest} s`;
};
export const percent = (covered: number, all: number) => `${Math.floor((covered / all) * 100)}%`;
