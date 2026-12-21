import type { RecordStore } from '@tupa/app-web/records';
import { createTrip, savePurchase, saveStop } from './actions';
import type { StopKind } from './model';
import { addDays, today } from './time';

type Plan = [
  day: number,
  time: string,
  endTime: string,
  kind: StopKind,
  title: string,
  place: string,
  notes?: string,
];

interface Sample {
  title: string;
  destination: string;
  scene: string;
  timeZone: string;
  currency: string;
  budgetMinor?: number;
  /** Days from today. Undefined leaves the trip without dates. */
  starts?: number;
  length?: number;
  people: string[];
  plans?: Plan[];
  ideas?: [kind: StopKind, name: string, notes?: string][];
  tasks?: [title: string, done: boolean][];
  purchases?: [day: number, title: string, minor: number, payer: number, sharedBy: number[]][];
}

const chinese: Sample[] = [
  {
    title: '京都，七天',
    destination: '日本京都',
    scene: 'tower',
    timeZone: 'Asia/Tokyo',
    currency: 'JPY',
    budgetMinor: 480_000,
    starts: -1,
    length: 7,
    people: ['我', '小满', '阿哲'],
    plans: [
      [0, '14:20', '15:40', 'train', '关西机场到京都', '特急 Haruka', '指定席在 4 号车厢'],
      [0, '16:30', '', 'stay', '入住町屋', '东山区，祇园附近', '自助入住，密码在邮件里'],
      [0, '19:00', '20:30', 'meal', '锦市场边上吃晚饭', '锦市场'],
      [
        1,
        '06:30',
        '09:00',
        'activity',
        '伏见稻荷大社',
        '伏见区深草',
        '清晨人最少，走到四辻就能看到全城',
      ],
      [1, '10:00', '11:00', 'meal', '鸭川边喝咖啡', '三条大桥附近'],
      [1, '14:00', '16:00', 'activity', '清水寺', '东山区清水'],
      [1, '18:30', '20:00', 'meal', '先斗町晚饭', '先斗町'],
      [1, '', '', 'activity', '给家里挑伴手礼', '四条通'],
      [2, '08:00', '09:30', 'activity', '岚山竹林', '右京区嵯峨'],
      [2, '10:30', '12:00', 'activity', '天龙寺庭园', '右京区嵯峨'],
      [2, '12:30', '13:30', 'meal', '汤豆腐', '嵯峨野'],
      [3, '09:30', '11:00', 'activity', '金阁寺', '北区金阁寺町'],
      [3, '13:00', '14:30', 'activity', '龙安寺石庭', '右京区龙安寺'],
      [4, '09:15', '10:00', 'train', '去奈良', '近铁京都站'],
      [4, '10:30', '13:00', 'activity', '奈良公园和东大寺', '奈良市杂司町'],
      [6, '11:00', '', 'stay', '退房', '东山区，祇园附近'],
    ],
    ideas: [
      ['activity', '哲学之道散步', '从银阁寺往南走'],
      ['meal', '一保堂喝茶'],
      ['activity', '贵船神社', '傍晚点灯以后更好看'],
      ['activity', '泡一次钱汤'],
    ],
    tasks: [
      ['买交通卡', true],
      ['预约西芳寺', false],
      ['带转换插头', false],
    ],
    purchases: [
      [0, 'Haruka 车票', 6_600, 0, [0, 1, 2]],
      [0, '锦市场晚饭', 9_840, 1, [0, 1, 2]],
      [1, '鸭川咖啡', 2_150, 2, [0, 2]],
    ],
  },
  {
    title: '里斯本的春天',
    destination: '葡萄牙里斯本',
    scene: 'bridge',
    timeZone: 'Europe/Lisbon',
    currency: 'EUR',
    budgetMinor: 240_000,
    starts: 38,
    length: 6,
    people: ['我', '小满'],
    plans: [
      [0, '15:00', '', 'stay', '入住阿尔法玛', '阿尔法玛老城'],
      [1, '10:00', '11:30', 'activity', '坐 28 路电车', '马丁莫尼斯广场'],
      [1, '16:00', '18:00', 'activity', '贝伦塔', '贝伦区'],
      [2, '09:30', '17:00', 'activity', '辛特拉一日', '辛特拉'],
    ],
    ideas: [
      ['activity', '罗卡角看日落'],
      ['meal', '贝伦蛋挞'],
    ],
    tasks: [['订辛特拉门票', false]],
  },
  {
    title: '马拉喀什',
    destination: '摩洛哥',
    scene: 'arch',
    timeZone: 'Africa/Casablanca',
    currency: 'MAD',
    people: ['我'],
    ideas: [
      ['activity', '马若雷勒花园', '提前在网上订票'],
      ['stay', '住一晚老城的庭院旅馆'],
    ],
  },
];

const english: Sample[] = [
  {
    title: 'Seven days in Kyoto',
    destination: 'Kyoto, Japan',
    scene: 'tower',
    timeZone: 'Asia/Tokyo',
    currency: 'JPY',
    budgetMinor: 480_000,
    starts: -1,
    length: 7,
    people: ['Me', 'Mia', 'Theo'],
    plans: [
      [
        0,
        '14:20',
        '15:40',
        'train',
        'Kansai Airport to Kyoto',
        'Haruka Express',
        'Reserved seats, car 4',
      ],
      [
        0,
        '16:30',
        '',
        'stay',
        'Check in at the townhouse',
        'Higashiyama, near Gion',
        'Self check-in. The code is in the email.',
      ],
      [0, '19:00', '20:30', 'meal', 'Dinner by Nishiki Market', 'Nishiki Market'],
      [
        1,
        '06:30',
        '09:00',
        'activity',
        'Fushimi Inari',
        'Fukakusa, Fushimi',
        'Quietest at dawn. The city opens up at Yotsutsuji.',
      ],
      [1, '10:00', '11:00', 'meal', 'Coffee by the Kamo River', 'Near Sanjo Bridge'],
      [1, '14:00', '16:00', 'activity', 'Kiyomizu-dera', 'Higashiyama'],
      [1, '18:30', '20:00', 'meal', 'Dinner in Pontocho', 'Pontocho Alley'],
      [1, '', '', 'activity', 'Pick gifts for home', 'Shijo Street'],
      [2, '08:00', '09:30', 'activity', 'Arashiyama bamboo grove', 'Saga, Ukyo'],
      [2, '10:30', '12:00', 'activity', 'Tenryu-ji garden', 'Saga, Ukyo'],
      [2, '12:30', '13:30', 'meal', 'Yudofu lunch', 'Sagano'],
      [3, '09:30', '11:00', 'activity', 'Kinkaku-ji', 'Kita'],
      [3, '13:00', '14:30', 'activity', 'Ryoan-ji rock garden', 'Ukyo'],
      [4, '09:15', '10:00', 'train', 'To Nara', 'Kintetsu Kyoto Station'],
      [4, '10:30', '13:00', 'activity', 'Nara Park and Todai-ji', 'Nara'],
      [6, '11:00', '', 'stay', 'Check out', 'Higashiyama, near Gion'],
    ],
    ideas: [
      ['activity', 'Walk the Philosopher’s Path', 'Head south from Ginkaku-ji'],
      ['meal', 'Tea at Ippodo'],
      ['activity', 'Kifune Shrine', 'Best once the lanterns are lit'],
      ['activity', 'Try a public bath'],
    ],
    tasks: [
      ['Buy transit cards', true],
      ['Reserve Saiho-ji', false],
      ['Pack a plug adapter', false],
    ],
    purchases: [
      [0, 'Haruka tickets', 6_600, 0, [0, 1, 2]],
      [0, 'Nishiki dinner', 9_840, 1, [0, 1, 2]],
      [1, 'Kamo River coffee', 2_150, 2, [0, 2]],
    ],
  },
  {
    title: 'Spring in Lisbon',
    destination: 'Lisbon, Portugal',
    scene: 'bridge',
    timeZone: 'Europe/Lisbon',
    currency: 'EUR',
    budgetMinor: 240_000,
    starts: 38,
    length: 6,
    people: ['Me', 'Mia'],
    plans: [
      [0, '15:00', '', 'stay', 'Check in at Alfama', 'Alfama'],
      [1, '10:00', '11:30', 'activity', 'Ride tram 28', 'Martim Moniz'],
      [1, '16:00', '18:00', 'activity', 'Belém Tower', 'Belém'],
      [2, '09:30', '17:00', 'activity', 'A day in Sintra', 'Sintra'],
    ],
    ideas: [
      ['activity', 'Sunset at Cabo da Roca'],
      ['meal', 'Pastéis de Belém'],
    ],
    tasks: [['Book Sintra tickets', false]],
  },
  {
    title: 'Marrakesh',
    destination: 'Morocco',
    scene: 'arch',
    timeZone: 'Africa/Casablanca',
    currency: 'MAD',
    people: ['Me'],
    ideas: [
      ['activity', 'Majorelle Garden', 'Book online in advance'],
      ['stay', 'One night in a riad in the medina'],
    ],
  },
];

/** Fill an empty store with example trips around today's date. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  for (const sample of locale.startsWith('zh') ? chinese : english) {
    const { timeZone, currency, starts, length = 1 } = sample;
    const first = starts === undefined ? undefined : addDays(today(timeZone, now), starts);
    const { zoneId } = await createTrip(store, {
      title: sample.title,
      scene: sample.scene,
      people: sample.people,
      details: {
        destination: sample.destination,
        timeZone,
        currency,
        budgetMinor: sample.budgetMinor,
        startDay: first,
        endDay: first && addDays(first, length - 1),
      },
    });
    const trip = { zoneId, timeZone };
    if (first)
      for (const [day, time, endTime, kind, title, place, notes] of sample.plans ?? [])
        await saveStop(store, trip, {
          title,
          kind,
          place,
          notes,
          day: addDays(first, day),
          time: time || undefined,
          endTime: endTime || undefined,
        });
    await store.write(zoneId, [
      ...(sample.ideas ?? []).map(([kind, name, notes]) => ({
        kind: 'create' as const,
        type: 'tupa.place',
        payload: { name, kind, ...(notes ? { notes } : {}) },
      })),
      ...(sample.tasks ?? []).map(([title, done]) => ({
        kind: 'create' as const,
        type: 'tupa.task',
        payload: { title, done },
      })),
    ]);
    const people = store
      .getSnapshot()
      .records.filter((r) => r.zoneId === zoneId && r.type === 'tupa.participant');
    // Records have no order of their own, so find each person by name.
    const ids = sample.people.map((name) => people.find((p) => p.payload.name === name)!.id);
    for (const [day, title, minor, payer, sharedBy] of sample.purchases ?? [])
      await savePurchase(store, zoneId, {
        title,
        minor,
        currency,
        day: addDays(first!, day),
        payer: ids[payer]!,
        sharedBy: sharedBy.map((i) => ids[i]!),
      });
  }
}
