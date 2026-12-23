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
    start: 'Start',
    api: 'API',
    tools: 'AI tools',
    guides: 'Guides',
    quality: 'Quality',
  },
  loading: 'Loading',
  none: 'No run has been published yet.',
  offline: 'The results could not be loaded. Try again in a moment.',
  lost: { title: 'This page *does not exist*', home: 'Go to the first page' },
  code: { label: 'Code', copy: 'Copy', copied: 'Copied', fold: 'Fold or unfold' },
  console: {
    request: 'Request',
    answer: 'Answer',
    address: 'Path',
    body: 'Body',
    try: 'Try it',
    send: 'Send',
    sending: 'Sending',
    example: (status: number) => `${status}, an example`,
    live: (status: number, took: number) => `${status} in ${took} ms, from the server in this page`,
    failed: 'The server in this page did not start. Try again.',
    reset: 'Start over',
    never: 'This one needs more than the server in this page has, so it cannot be tried here.',
  },
  search: {
    open: 'Search',
    title: 'Find anything',
    label: 'A request, guide, type or tool',
    clear: 'Clear',
    none: 'Nothing has these words.',
    kinds: {
      request: 'Request',
      guide: 'Guide',
      type: 'Type',
      tool: 'AI tool',
      feature: 'Film',
    },
  },
  home: {
    title: ['Build on *a cloud*', '*that people own*'],
    lead: 'Your app keeps its data on *the server of the person who uses it*. One API for records, files, sync, search and assistants.',
    start: 'Start in five minutes',
    read: 'Read the API',
    facts: { requests: 'requests', types: 'record types', tools: 'tools for AI' },
    console: 'A real Tupa server runs in this page. Change the request and send it.',
    tasks: {
      save: 'Save a note',
      ask: 'Ask',
      sync: 'Sync',
    },
    ways: 'What you can *build*',
    way: {
      app: [
        'An app',
        'One command makes a web and iPhone app that signs in, works offline and syncs.',
      ],
      script: [
        'A script',
        'A token and one request are enough. Any language that speaks HTTP will do.',
      ],
      assistant: [
        'An assistant',
        'Any AI that speaks MCP can look things up, and suggest changes the person approves.',
      ],
      server: [
        'A part of the server',
        'Swap the database, the file storage, the search or the model.',
      ],
    },
    api: 'Everything *the API does*',
    built: 'How it is *put together*',
    builtLead:
      'Every app talks to *one server that a person owns*. The host, the storage and the AI can each be replaced.',
    architecture:
      'Apps connect through the HTTP API or SDK, AI agents through MCP and guests by invitation. Tupa checks every request before it reaches records, files, search and sync. On the other side are the database, file storage and optional AI models.',
    guides: 'The guides behind it',
    proof: 'Tested *on film*',
    proofLead: 'A computer uses every feature *as a person would*, and films it.',
    changes: 'What is *new*',
    allChanges: 'All changes',
  },
  start: {
    title: ['From nothing', '*to your first record*'],
    lead: 'Tupa runs on *your own computer* for this. Nothing leaves it, and one folder removes it again.',
    needs: 'You need Node.js 24.11 or later, pnpm and Git.',
    steps: {
      run: ['Run a server', 'It answers on port 8787. Keep this terminal open.'],
      own: [
        'Make it yours',
        'The server prints a link that opens the page for your account. Choose a password there, because the next step uses it. The link ends after a while. This command, in a second terminal in the same folder, makes a new one.',
      ],
      token: [
        'Get a token',
        'In the second terminal, put in your address, and type the password, which stays hidden. The second block signs in and makes a token for your program. This one may also write, and ends after 30 days.',
      ],
      save: [
        'Save a record and find it again',
        'A record has a type and a payload. Words in it can be searched at once.',
      ],
    },
    next: 'Where to go *from here*',
    paths: {
      app: ['Make an app', 'The template already signs in, works offline and syncs.'],
      api: ['Write a script', 'Every request, with an example you can run.'],
      tools: ['Connect an assistant', 'What it can do, and how it gets permission.'],
      types: [
        'Look at the record types',
        'Notes, tasks, trips and the rest, field by field. Or define your own.',
      ],
      language: ['Use another language', 'The OpenAPI file generates a client for almost any.'],
    },
  },
  api: {
    title: 'One API for *all of it*',
    lead: 'Try any request here, *without an account*. A real server runs in this page and forgets everything when you leave.',
    file: 'OpenAPI file',
    all: 'All of the API',
    rules: 'The same for every request',
    rule: {
      address: [
        'Address',
        'Every person has a server of their own, so ask for its address. It describes itself at /openapi.json.',
      ],
      token: [
        'Token',
        'Send “Authorization: Bearer” and a token. An app gets one that opens only what the person allowed.',
      ],
      zone: [
        'Zone',
        'Records live in zones, such as one trip. Without “X-Zone-Id” the personal zone is meant.',
      ],
      error: [
        'Errors',
        'A code to act on in “error”. 409 means that something changed in the meantime.',
      ],
    },
    open: 'No token needed',
    path: 'In the path',
    query: 'After the path',
    headers: 'Headers',
    body: 'Body',
    answer: 'Answer',
    required: 'required',
    inside: (n: number) => (n === 1 ? '1 value' : `${n} values`),
    guides: 'Read more',
    next: 'Next',
  },
  types: {
    name: 'Record types',
    title: 'What *a record* can be',
    lead: 'These types are built in, so *apps understand each other’s records*. An app can bring its own as well.',
    own: 'Define your own type',
    save: 'Save one',
    fields: 'Payload',
    all: 'All types',
  },
  tools: {
    title: 'What an assistant *can do*',
    lead: 'Claude, ChatGPT and any other that speaks MCP connect to */mcp* on the person’s server.',
    connect: 'How it connects',
    how: [
      'The person adds the address of their server to the assistant.',
      'A page of the server asks what the assistant may see and change.',
      'The assistant gets only the tools for that. A tool that saves asks the person first.',
    ],
    guide: 'Connect ChatGPT or Claude',
    reads: 'Tools that only look',
    writes: 'Tools that prepare or save a change',
    nothing: 'It needs no values.',
    call: 'Call a tool',
  },
  changes: {
    title: 'What *changed*',
    lead: 'Every feature and fix, *straight from the history* of the code.',
    kinds: { new: 'New', fixed: 'Fixed' },
  },
  quality: {
    name: 'Tests',
    parts: 'Quality',
    features: 'Features',
    screens: 'Screens',
    coverage: 'Coverage',
    runs: 'Runs',
    title: ['Tested *on film*'],
    lead: 'A computer uses Tupa *as a person would*, and films it. Watch what it does, and see what the last run found.',
    good: 'All checks passed',
    bad: 'Something failed',
    facts: { films: 'features filmed', lines: 'of the code run by tests', checks: 'checks passed' },
    how: 'How it is *tested*',
    howLead: 'What each check proves, and how long the last one took.',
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
    next: 'Next',
    menu: 'All guides',
    source: 'Read or change it on GitHub',
  },
  foot: {
    source: 'Source',
    site: 'tupa.one',
    demo: 'Try the demo',
    changes: 'Changes',
    openapi: 'OpenAPI file',
    llms: 'For AI: llms.txt',
    line: 'Everything here uses made-up data.',
  },
};
export type Copy = typeof en;

const zh: Copy = {
  name: 'Tupa 开发者站',
  nav: {
    label: '页面',
    start: '开始',
    api: '接口',
    tools: 'AI 工具',
    guides: '指南',
    quality: '质量',
  },
  loading: '正在加载',
  none: '还没有发布过测试结果。',
  offline: '没能读到测试结果，请稍后再试。',
  lost: { title: '*没有*这个页面', home: '回到首页' },
  code: { label: '代码', copy: '复制', copied: '已复制', fold: '折叠或展开' },
  console: {
    request: '请求',
    answer: '返回',
    address: '路径',
    body: '内容',
    try: '试一试',
    send: '发送',
    sending: '正在发送',
    example: (status) => `${status}，示例`,
    live: (status, took) => `${status}，${took} 毫秒，由本页里的服务器返回`,
    failed: '本页里的服务器没能启动，请再试一次。',
    reset: '重新开始',
    never: '这个请求需要的东西，本页里的服务器没有，所以不能在这里试。',
  },
  search: {
    open: '搜索',
    title: '找点什么',
    label: '接口、指南、类型或工具',
    clear: '清空',
    none: '没有找到。',
    kinds: { request: '接口', guide: '指南', type: '类型', tool: 'AI 工具', feature: '录像' },
  },
  home: {
    title: ['在*用户自己的云*上', '做应用'],
    lead: '应用的数据存在*使用者自己的服务器*里。记录、文件、同步、搜索和 AI 助手，都用同一套接口。',
    start: '五分钟上手',
    read: '看接口文档',
    facts: { requests: '个接口', types: '种记录类型', tools: '个 AI 工具' },
    console: '这一页里运行着一台真的 Tupa 服务器。改一改请求，发出去试试。',
    tasks: { save: '存一条笔记', ask: '问一个问题', sync: '同步设备' },
    ways: '可以*做什么*',
    way: {
      app: ['做一个应用', '一条命令生成网页和 iPhone 应用，登录、离线和同步都已经能用。'],
      script: ['写一个脚本', '一个令牌加一个请求就够了，能发 HTTP 的语言都行。'],
      assistant: ['接一个 AI 助手', '支持 MCP 的 AI 都能查资料，也能提出修改，由本人同意后保存。'],
      server: ['换掉服务器的一部分', '数据库、文件存储、搜索和模型都可以替换。'],
    },
    api: '接口*能做的事*',
    built: '整体*怎么搭*',
    builtLead: '所有应用都连到*一台属于用户自己的服务器*。主机、存储和 AI 都可以各自更换。',
    architecture:
      '应用通过 HTTP 接口或 SDK 连接，AI 助手通过 MCP 连接，客人凭邀请进入。每个请求都先经过 Tupa 检查，才能到达记录、文件、搜索和同步。另一边是数据库、文件存储和可选的 AI 模型。',
    guides: '背后的指南',
    proof: '测试*录给你看*',
    proofLead: '电脑*像人一样*使用每个功能，同时录像。',
    changes: '最近*更新*',
    allChanges: '全部更新',
  },
  start: {
    title: ['从零开始', '*存下第一条记录*'],
    lead: '这里让 Tupa 跑在*你自己的电脑*上，数据不会离开它，删掉一个文件夹就恢复原样。',
    needs: '需要 Node.js 24.11 或更新的版本、pnpm 和 Git。',
    steps: {
      run: ['启动服务器', '它在 8787 端口应答。这个终端窗口要一直开着。'],
      own: [
        '归到自己名下',
        '服务器会给出一个链接，打开就是创建账号的页面。请设一个密码，下一步要用。链接过一阵会失效，在同一个文件夹里另开一个终端，用这条命令就能拿到新的。',
      ],
      token: [
        '拿到令牌',
        '在第二个终端里，换成自己的邮箱，再输入密码，密码不会显示。第二段会登录，并给自己的程序做一个令牌。这个令牌也能写入，30 天后失效。',
      ],
      save: ['存一条记录，再找出来', '记录有类型和内容，里面的文字马上就能搜到。'],
    },
    next: '接下来*去哪里*',
    paths: {
      app: ['做一个应用', '模板已经能登录、离线使用和同步。'],
      api: ['写一个脚本', '每个请求都有能直接运行的例子。'],
      tools: ['接一个 AI 助手', '它能做什么，怎样得到许可。'],
      types: ['看看记录类型', '笔记、待办、旅行等等，逐个字段说明，也可以自己定义。'],
      language: ['用别的语言', '用 OpenAPI 文件，几乎能生成任何语言的客户端。'],
    },
  },
  api: {
    title: '一套接口，*全都管到*',
    lead: '每个请求都能在这里试，*不用注册*。这一页里运行着一台真的服务器，离开后什么都不留。具体说明只有英文。',
    file: 'OpenAPI 文件',
    all: '全部接口',
    rules: '每个请求都一样的部分',
    rule: {
      address: [
        '地址',
        '每个人都有自己的服务器，所以要先问地址。服务器在 /openapi.json 描述自己。',
      ],
      token: [
        '令牌',
        '带上 “Authorization: Bearer” 和令牌。应用拿到的令牌只能打开本人允许的部分。',
      ],
      zone: ['空间', '记录存在空间里，比如一次旅行就是一个空间。不写 “X-Zone-Id” 就是个人空间。'],
      error: ['出错', '“error” 里是可以直接判断的代码。409 表示内容在这期间被改过。'],
    },
    open: '不需要令牌',
    path: '路径里的值',
    query: '路径后面的值',
    headers: '请求头',
    body: '内容',
    answer: '返回',
    required: '必填',
    inside: (n) => `${n} 个值`,
    guides: '延伸阅读',
    next: '下一个',
  },
  types: {
    name: '记录类型',
    title: '一条*记录*可以是什么',
    lead: '这些类型是内置的，*应用之间因此能看懂彼此的记录*。应用也可以带来自己的类型。',
    own: '定义自己的类型',
    save: '存一条试试',
    fields: '内容',
    all: '全部类型',
  },
  tools: {
    title: 'AI 助手*能做什么*',
    lead: 'Claude、ChatGPT 和其他支持 MCP 的助手，都连到用户服务器上的 */mcp*。',
    connect: '怎么连上',
    how: [
      '本人把自己服务器的地址加到助手里。',
      '服务器打开一个页面，问助手可以看什么、改什么。',
      '助手只得到相应的工具。要保存东西的工具，会先问本人。',
    ],
    guide: '连接 ChatGPT 或 Claude',
    reads: '只查看的工具',
    writes: '准备或保存改动的工具',
    nothing: '不需要任何值。',
    call: '调用一个工具',
  },
  changes: {
    title: '最近*改了什么*',
    lead: '每个新功能和修复，*直接来自代码的历史*，只有英文。',
    kinds: { new: '新增', fixed: '修复' },
  },
  quality: {
    name: '测试',
    parts: '质量',
    features: '功能',
    screens: '屏幕',
    coverage: '覆盖率',
    runs: '运行记录',
    title: ['Tupa 的测试，*录给你看*'],
    lead: '电脑*像人一样*使用 Tupa，同时录像。这里能看到它做了什么，以及最近一次的结果。',
    good: '全部检查通过',
    bad: '有检查没通过',
    facts: { films: '个功能有录像', lines: '的代码被测试跑过', checks: '项检查通过' },
    how: '怎么*测试*',
    howLead: '每项检查证明什么，最近一次用了多久。',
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
    next: '下一篇',
    menu: '全部指南',
    source: '在 GitHub 上查看或修改',
  },
  foot: {
    source: '代码',
    site: 'tupa.one',
    demo: '试用演示',
    changes: '更新',
    openapi: 'OpenAPI 文件',
    llms: '给 AI 看：llms.txt',
    line: '这里的内容全部是示例数据。',
  },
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
  'Pages at rest draw nothing': {
    en: 'A page that nobody touches leaves the computer alone.',
    zh: '没人动的页面不再占用电脑。',
  },
  'From page to page on the website': {
    en: 'Nothing flashes when you go through the website.',
    zh: '在官网各页之间切换不会闪。',
  },
  'From page to page on the developer site': {
    en: 'The logo and the menus of this site stay while its pages change.',
    zh: '在本站各页之间切换时，logo 和菜单一直不动。',
  },
  'The apps for Android': {
    en: 'Every Android app, and the start of a new one, builds and passes its tests.',
    zh: '每个安卓应用，以及新应用的起点，都能构建，测试通过。',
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
