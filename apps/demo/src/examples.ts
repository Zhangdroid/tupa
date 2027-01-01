/** The language of the visitor: Chinese examples for Chinese, English ones for everyone else. */
export type Say = (english: string, chinese: string) => string;

export interface Example {
  /** Days before today when it was written down. */
  ago: number;
  /** The type without `tupa.`, or the full type of an app. */
  type: string;
  payload: Record<string, unknown>;
  /** A file of `public/demo` that belongs to it. */
  file?: string;
  /** Others name it by this word. */
  key?: string;
  /** The book of a passage, or the place of a visit. */
  about?: string;
  /** The folder that it lies in. */
  folder?: string;
  /** Written again later, so that it has earlier versions. */
  then?: { ago: number; patch: Record<string, unknown> }[];
  /** It lies in the bin. */
  binned?: true;
}

const day = 86_400_000;
/** A moment some days from now, at a time of the reader's own clock. */
const moment = (days: number, hour: number, minute = 0) => {
  const at = new Date(Date.now() + days * day);
  at.setHours(hour, minute, 0, 0);
  return at.toISOString();
};
const today = (days: number) => moment(days, 12).slice(0, 10);

/**
 * What Alex has kept over two years. All of it is made up, and there is at least one of everything
 * that a page can show, with a little of the disorder that a real library has.
 */
export const examples = (t: Say): Example[] => {
  const photo = (
    ago: number,
    file: string,
    title: string,
    lat: number,
    lng: number,
    more: object = {},
  ): Example => ({
    ago,
    type: 'photo',
    file: `${file}.webp`,
    payload: { title, takenAt: moment(-ago, 16, 20), location: { lat, lng }, ...more },
  });
  const book = (ago: number, title: string, author: string, more: object = {}, key?: string) => ({
    ago,
    type: 'book',
    payload: { title, author, ...more },
    ...(key && { key }),
  });
  return [
    { ago: 702, type: 'folder', key: 'home', payload: { title: t('Home', '家里') } },
    { ago: 702, type: 'folder', key: 'papers', payload: { title: t('Papers', '证件和单据') } },
    {
      ...{ ago: 701, type: 'document', file: 'lease.pdf', folder: 'home' },
      payload: { title: t('Rental contract', '租房合同'), mime: 'application/pdf' },
    },
    {
      ago: 690,
      type: 'person',
      key: 'mia',
      payload: {
        name: t('Mia Lindqvist', '小满'),
        email: 'mia@example.com',
        // The trip that Mia shares with Alex is for this day.
        birthday: `1993-${today(97).slice(5)}`,
        relationship: t('Roommate from university', '大学室友'),
        emoji: '🦊',
        phone: '+49 30 5550 0177',
        livesIn: {
          name: t('Berlin', '柏林'),
          detail: t('Germany', '德国'),
          country: 'DE',
          timeZone: 'Europe/Berlin',
          latitude: 52.52,
          longitude: 13.41,
        },
      },
    },
    { ago: 690, type: 'participant', key: 'me', payload: { name: 'Alex' } },
    {
      ago: 690,
      type: 'person',
      key: 'theo',
      payload: {
        name: t('Theo Brandt', '阿哲'),
        // Nobody knows the year.
        birthday: `--${today(16).slice(5)}`,
        relationship: t('Comes along on every trip', '旅伴'),
        emoji: '🐻',
        livesIn: {
          name: t('Lisbon', '里斯本'),
          detail: t('Portugal', '葡萄牙'),
          country: 'PT',
          timeZone: 'Europe/Lisbon',
          latitude: 38.72,
          longitude: -9.13,
        },
      },
    },
    {
      ago: 655,
      type: 'contact',
      payload: { name: t('Dr. Weber, dentist', '韦医生（牙科）'), email: 'practice@example.com' },
    },
    {
      ago: 655,
      type: 'organization',
      payload: { name: t('Harbour Rowing Club', '港湾赛艇俱乐部') },
    },
    photo(612, 'ice', t('Ice on the lake', '湖面结冰了'), 61.5, 23.8),
    book(
      598,
      t('The Summer Book', '夏日书'),
      t('Tove Jansson', '托芙·扬松'),
      { read: true },
      'summer',
    ),
    book(
      592,
      t('Notes from a Lighthouse', '灯塔手记'),
      t('An example author', '示例作者'),
      {},
      'lighthouse',
    ),
    {
      ago: 590,
      type: 'highlight',
      about: 'lighthouse',
      payload: {
        page: 41,
        excerpt: t(
          'The light does not look for the boats. It only stays where they can find it.',
          '灯光不去找船，它只是待在船能找到它的地方。',
        ),
      },
    },
    {
      ago: 561,
      type: 'note',
      key: 'lock',
      payload: {
        title: t('Bike lock', '自行车锁'),
        content: t('The spare key is behind the blue pot.', '备用钥匙放在蓝色花盆后面。'),
        tags: [t('home', '家里')],
      },
      then: [
        {
          ago: 212,
          patch: {
            content: t(
              'The spare key is in the top drawer of the hallway, on the left.',
              '备用钥匙在玄关最上面的抽屉里，靠左边。',
            ),
          },
        },
      ],
    },
    photo(530, 'pines', t('Above the pines', '松林上面'), 47.56, 10.22),
    {
      ...{ ago: 498, type: 'document', file: 'policy.pdf', folder: 'papers' },
      payload: { title: t('Household insurance', '家财保险单'), mime: 'application/pdf' },
    },
    photo(455, 'autumn', t('First leaves', '第一片落叶'), 52.51, 13.35),
    book(
      440,
      t('A Field Guide to Getting Lost', '迷路指南'),
      t('Rebecca Solnit', '丽贝卡·索尔尼特'),
      {
        read: true,
      },
    ),
    {
      ago: 421,
      type: 'bookmark',
      payload: {
        title: t('How to repot a fig tree', '无花果树怎么换盆'),
        url: 'https://example.com/fig-tree',
      },
    },
    photo(388, 'road', t('Sunflowers by the road', '路边的向日葵'), 43.8, 11.1),
    photo(371, 'beach', t('Empty beach', '没有人的海滩'), 38.2, 13.33),
    {
      ...{ ago: 371, type: 'video', file: 'walk.mp4' },
      payload: {
        title: t('Along the water', '沿着水边走'),
        duration: 5,
        takenAt: moment(-371, 18),
      },
    },
    photo(369, 'villa', t('The old villa', '老别墅'), 45.43, 12.33),
    photo(368, 'lagoon', t('Morning on the lagoon', '潟湖的早晨'), 45.44, 12.36),
    photo(367, 'crossing', t('Crossing at noon', '中午的十字路口'), 38.11, 13.36),
    {
      ago: 344,
      type: 'conversation',
      payload: { title: t('Rowing on Sunday', '周日划船'), participants: [t('Theo', '阿哲')] },
    },
    {
      ago: 344,
      type: 'message',
      payload: {
        content: t('I can bring the big thermos. Eight o’clock?', '我可以带那个大保温壶。八点见？'),
        from: t('Theo', '阿哲'),
      },
    },
    {
      ago: 330,
      type: 'collection',
      key: 'shelf',
      payload: { title: t('Read this winter', '这个冬天要读的'), collectionV1: { favorite: true } },
    },
    book(
      329,
      t('The Left Hand of Darkness', '黑暗的左手'),
      t('Ursula K. Le Guin', '厄休拉·勒古恩'),
      {},
      'dark',
    ),
    book(329, t('Kitchen', '厨房'), t('Banana Yoshimoto', '吉本芭娜娜'), { read: true }),
    {
      ago: 301,
      type: 'place',
      key: 'cafe',
      payload: {
        name: t('Café Lindgren', '林德咖啡馆'),
        location: { lat: 52.5009, lng: 13.4215 },
        note: t('The table by the window', '靠窗的那张桌子'),
      },
    },
    { ago: 299, type: 'visit', about: 'cafe', payload: { day: today(-299) } },
    {
      ago: 288,
      type: 'email',
      payload: {
        subject: t('Your night train is confirmed', '夜间火车已确认'),
        from: 'tickets@example.com',
        content: t(
          'Two beds in one cabin, departure 21:08 from platform 9.',
          '同一包厢的两个铺位，21:08 从 9 站台发车。',
        ),
      },
    },
    photo(262, 'valley', t('Up in the valley', '山谷上面'), 46.62, 8.03),
    photo(261, 'acacia', t('One tree', '一棵树'), -24.0, 31.5),
    {
      ago: 240,
      type: 'workout',
      payload: { title: t('Rowing, 8 km', '划船 8 公里'), duration: 2640, exercises: [] },
    },
    {
      ...{ ago: 188, type: 'file', file: 'ticket.pdf', folder: 'papers' },
      payload: { title: t('Concert ticket', '音乐会门票'), mime: 'application/pdf' },
    },
    {
      ago: 150,
      type: 'note',
      payload: {
        title: t('Lentil soup', '小扁豆汤'),
        content: t(
          'Red lentils, one lemon, cumin, and far more onions than seems right. Forty minutes.',
          '红扁豆、一个柠檬、孜然，洋葱要比你想的多得多。煮四十分钟。',
        ),
        tags: [t('recipes', '菜谱')],
      },
    },
    photo(121, 'studio', t('The new studio', '新工作室'), 52.49, 13.42),
    photo(96, 'window', t('Light in the hallway', '走廊里的光'), 52.5, 13.4),
    {
      ago: 95,
      type: 'bookmark',
      payload: { title: t('Tide tables', '潮汐表'), url: 'https://example.com/tides' },
    },
    book(83, t('Braiding Sweetgrass', '编结茅香'), t('Robin Wall Kimmerer', '罗宾·沃尔·基默尔'), {
      reading: 0.4,
    }),
    {
      ...{ ago: 71, type: 'audio', file: 'tune.m4a' },
      payload: { title: t('A tune to remember', '想记住的旋律'), duration: 3 },
    },
    photo(58, 'riverside', t('Lights on the river', '江边的灯'), 31.24, 121.49),
    photo(57, 'promenade', t('Last warm evening', '最后一个暖和的傍晚'), 43.55, 10.31),
    {
      ago: 40,
      type: 'email',
      payload: {
        subject: t('The heating will be read on Tuesday', '周二上门抄暖气表'),
        from: 'house@example.com',
        content: t(
          'Between 9 and 11. Someone has to be at home.',
          '九点到十一点之间，家里需要有人。',
        ),
      },
    },
    {
      ago: 33,
      type: 'workout',
      payload: { title: t('Rowing, 10 km', '划船 10 公里'), duration: 3180, exercises: [] },
    },
    {
      ago: 21,
      type: 'app.herbs.plant',
      payload: { name: t('Basil', '罗勒'), spot: t('Kitchen window', '厨房窗台'), everyDays: 2 },
    },
    {
      ago: 21,
      type: 'app.herbs.plant',
      payload: { name: t('Rosemary', '迷迭香'), spot: t('Balcony', '阳台'), everyDays: 9 },
    },
    {
      ago: 14,
      type: 'event',
      key: 'dinner',
      payload: {
        title: t('Dinner with Mia', '和小满吃晚饭'),
        start: moment(-11, 19),
        end: moment(-11, 21, 30),
        place: t('Café Lindgren', '林德咖啡馆'),
      },
    },
    {
      ago: 12,
      type: 'event',
      payload: { title: t('Dentist', '看牙'), start: moment(9, 8, 30), end: moment(9, 9) },
    },
    {
      ago: 9,
      type: 'task',
      payload: { title: t('Renew the passport', '换护照'), done: false, due: today(24) },
    },
    {
      ago: 9,
      type: 'task',
      payload: { title: t('Send Theo the boat photos', '把船的照片发给阿哲'), done: true },
    },
    {
      ago: 6,
      type: 'task',
      payload: { title: t('Water the rosemary', '给迷迭香浇水'), due: today(2) },
    },
    {
      ago: 4,
      type: 'note',
      payload: {
        title: t('Ideas for the balcony', '阳台的想法'),
        content: t(
          'A bench that opens. String lights, warm ones. Ask Mia about the fig.',
          '能打开储物的长凳。挂一串暖色的灯。问问小满那棵无花果。',
        ),
        tags: [t('home', '家里')],
      },
    },
    {
      ago: 180,
      type: 'note',
      payload: {
        title: t('Old shopping list', '旧的购物清单'),
        content: t('Milk, bread, light bulbs', '牛奶、面包、灯泡'),
      },
      binned: true,
    },
    {
      ago: 45,
      type: 'bookmark',
      payload: {
        title: t('A page that no longer exists', '已经打不开的网页'),
        url: 'https://example.com/gone',
      },
      binned: true,
    },
    {
      ago: 8,
      type: 'event',
      payload: { title: t('Cancelled call', '取消了的通话'), start: moment(-3, 15) },
      binned: true,
    },
  ];
};

/** Which belongs to which, by their words. */
export const links = [
  ['dinner', 'mia', 'attendee'],
  ['shelf', 'dark', 'collectionMember'],
  ['shelf', 'summer', 'collectionMember'],
] as const;

/** An app that someone made for Alex. It has its own type of record. */
export const herbs = {
  version: 2 as const,
  appId: 'app.herbs',
  access: [{ type: 'tupa.photo', mode: 'read' as const }],
  types: {
    'app.herbs.plant': { title: 'name', shares: ['name', 'spot'], suggests: ['spot'] },
  },
};
