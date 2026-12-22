import type { SceneName } from '@tupa/scenes';

export interface PlaceGuess {
  timeZone: string;
  currency: string;
  scene: SceneName;
}

/** Time zone, currency, scene and the names people type. The first match in the text wins. */
const table: [timeZone: string, currency: string, scene: SceneName, names: string][] = [
  // Cities that differ from the rest of their country come first.
  ['Asia/Tokyo', 'JPY', 'city', '东京 大阪 横滨 tokyo osaka yokohama'],
  ['Asia/Tokyo', 'JPY', 'mountain', '北海道 富士 长野 札幌 hokkaido fuji nagano sapporo'],
  ['Asia/Tokyo', 'JPY', 'coast', '冲绳 okinawa'],
  ['Asia/Hong_Kong', 'HKD', 'city', '香港 hong kong'],
  ['Asia/Macau', 'MOP', 'city', '澳门 macau macao'],
  ['Asia/Taipei', 'TWD', 'city', '台湾 台北 taiwan taipei'],
  ['Asia/Shanghai', 'CNY', 'city', '上海 深圳 广州 重庆 shanghai shenzhen guangzhou chongqing'],
  [
    'Asia/Shanghai',
    'CNY',
    'mountain',
    '西藏 拉萨 云南 大理 丽江 香格里拉 四川 川西 九寨 张家界 黄山 新疆 tibet lhasa yunnan dali lijiang sichuan xinjiang',
  ],
  [
    'Asia/Shanghai',
    'CNY',
    'coast',
    '三亚 海南 青岛 厦门 大连 舟山 sanya hainan qingdao xiamen dalian',
  ],
  ['Asia/Shanghai', 'CNY', 'bridge', '苏州 杭州 乌镇 绍兴 suzhou hangzhou'],
  ['Asia/Shanghai', 'CNY', 'tower', '北京 西安 洛阳 中国 beijing xian china'],
  ['America/Los_Angeles', 'USD', 'bridge', '旧金山 san francisco'],
  ['America/Los_Angeles', 'USD', 'coast', '洛杉矶 圣地亚哥 los angeles san diego california'],
  ['America/Los_Angeles', 'USD', 'city', '西雅图 拉斯维加斯 seattle las vegas portland'],
  ['America/Denver', 'USD', 'mountain', '黄石 丹佛 yellowstone denver colorado utah'],
  ['America/Chicago', 'USD', 'city', '芝加哥 chicago austin dallas houston'],
  ['Pacific/Honolulu', 'USD', 'coast', '夏威夷 hawaii honolulu maui'],
  ['America/Anchorage', 'USD', 'mountain', '阿拉斯加 alaska anchorage'],
  ['America/New_York', 'USD', 'coast', '迈阿密 miami florida'],
  [
    'America/New_York',
    'USD',
    'city',
    '纽约 波士顿 华盛顿 美国 new york boston washington united states usa',
  ],
  ['America/Vancouver', 'CAD', 'mountain', '温哥华 班夫 vancouver banff'],
  ['America/Toronto', 'CAD', 'city', '多伦多 加拿大 toronto montreal canada'],
  ['Australia/Perth', 'AUD', 'coast', '珀斯 perth'],
  ['Australia/Sydney', 'AUD', 'coast', '悉尼 墨尔本 澳大利亚 澳洲 sydney melbourne australia'],
  ['Asia/Makassar', 'IDR', 'coast', '巴厘 bali'],
  ['Asia/Jakarta', 'IDR', 'coast', '雅加达 印尼 印度尼西亚 jakarta indonesia'],
  ['Atlantic/Canary', 'EUR', 'coast', '加那利 canary tenerife'],
  // Then countries, with the cities people name most.
  ['Asia/Tokyo', 'JPY', 'tower', '日本 京都 奈良 japan kyoto nara'],
  ['Asia/Seoul', 'KRW', 'city', '韩国 首尔 釜山 济州 korea seoul busan jeju'],
  ['Asia/Bangkok', 'THB', 'tower', '泰国 曼谷 清迈 thailand bangkok chiang mai'],
  ['Asia/Bangkok', 'THB', 'coast', '普吉 苏梅 phuket samui'],
  ['Asia/Ho_Chi_Minh', 'VND', 'coast', '越南 河内 岘港 胡志明 vietnam hanoi da nang saigon'],
  ['Asia/Singapore', 'SGD', 'city', '新加坡 singapore'],
  ['Asia/Kuala_Lumpur', 'MYR', 'city', '马来西亚 吉隆坡 沙巴 malaysia kuala lumpur sabah'],
  ['Asia/Manila', 'PHP', 'coast', '菲律宾 长滩 宿务 philippines boracay cebu'],
  ['Asia/Phnom_Penh', 'KHR', 'tower', '柬埔寨 吴哥 cambodia angkor'],
  ['Asia/Kolkata', 'INR', 'arch', '印度 德里 india delhi jaipur mumbai'],
  ['Asia/Kathmandu', 'NPR', 'mountain', '尼泊尔 加德满都 nepal kathmandu'],
  ['Asia/Colombo', 'LKR', 'coast', '斯里兰卡 sri lanka'],
  ['Indian/Maldives', 'MVR', 'coast', '马尔代夫 maldives'],
  ['Asia/Dubai', 'AED', 'city', '迪拜 阿联酋 dubai abu dhabi emirates'],
  ['Europe/Istanbul', 'TRY', 'arch', '土耳其 伊斯坦布尔 turkey türkiye istanbul cappadocia'],
  ['Africa/Cairo', 'EGP', 'arch', '埃及 开罗 egypt cairo luxor'],
  [
    'Africa/Casablanca',
    'MAD',
    'arch',
    '摩洛哥 马拉喀什 卡萨布兰卡 morocco marrakesh marrakech casablanca fes',
  ],
  ['Africa/Johannesburg', 'ZAR', 'coast', '南非 开普敦 south africa cape town'],
  ['Africa/Nairobi', 'KES', 'mountain', '肯尼亚 kenya nairobi'],
  [
    'Europe/London',
    'GBP',
    'bridge',
    '英国 伦敦 爱丁堡 england scotland united kingdom london edinburgh',
  ],
  ['Europe/Dublin', 'EUR', 'coast', '爱尔兰 都柏林 ireland dublin'],
  ['Europe/Paris', 'EUR', 'arch', '法国 巴黎 尼斯 普罗旺斯 france paris nice provence'],
  ['Europe/Rome', 'EUR', 'mountain', '多洛米蒂 dolomites'],
  ['Europe/Rome', 'EUR', 'bridge', '威尼斯 佛罗伦萨 venice florence'],
  ['Europe/Rome', 'EUR', 'arch', '意大利 罗马 米兰 italy rome milan sicily'],
  [
    'Europe/Madrid',
    'EUR',
    'arch',
    '西班牙 马德里 巴塞罗那 塞维利亚 spain madrid barcelona seville',
  ],
  ['Europe/Lisbon', 'EUR', 'bridge', '葡萄牙 里斯本 波尔图 portugal lisbon porto'],
  [
    'Europe/Zurich',
    'CHF',
    'mountain',
    '瑞士 苏黎世 日内瓦 采尔马特 switzerland zurich geneva zermatt interlaken',
  ],
  ['Europe/Vienna', 'EUR', 'mountain', '奥地利 维也纳 哈尔施塔特 austria vienna salzburg'],
  ['Europe/Berlin', 'EUR', 'city', '德国 柏林 慕尼黑 germany berlin munich hamburg'],
  ['Europe/Amsterdam', 'EUR', 'bridge', '荷兰 阿姆斯特丹 netherlands amsterdam'],
  ['Europe/Brussels', 'EUR', 'bridge', '比利时 布鲁塞尔 belgium brussels bruges'],
  ['Europe/Prague', 'CZK', 'bridge', '捷克 布拉格 czech prague'],
  ['Europe/Budapest', 'HUF', 'bridge', '匈牙利 布达佩斯 hungary budapest'],
  ['Europe/Athens', 'EUR', 'coast', '希腊 雅典 圣托里尼 greece athens santorini'],
  ['Europe/Zagreb', 'EUR', 'coast', '克罗地亚 croatia dubrovnik split'],
  ['Europe/Copenhagen', 'DKK', 'coast', '丹麦 哥本哈根 denmark copenhagen'],
  ['Europe/Oslo', 'NOK', 'mountain', '挪威 奥斯陆 罗弗敦 norway oslo bergen lofoten tromso'],
  ['Europe/Stockholm', 'SEK', 'city', '瑞典 斯德哥尔摩 sweden stockholm'],
  ['Europe/Helsinki', 'EUR', 'mountain', '芬兰 赫尔辛基 罗瓦涅米 finland helsinki lapland'],
  ['Atlantic/Reykjavik', 'ISK', 'mountain', '冰岛 雷克雅未克 iceland reykjavik'],
  ['Pacific/Auckland', 'NZD', 'mountain', '新西兰 奥克兰 皇后镇 new zealand auckland queenstown'],
  ['America/Mexico_City', 'MXN', 'arch', '墨西哥 mexico oaxaca'],
  ['America/Lima', 'PEN', 'mountain', '秘鲁 马丘比丘 库斯科 peru cusco machu picchu lima'],
  ['America/Santiago', 'CLP', 'mountain', '智利 chile patagonia'],
  ['America/Argentina/Buenos_Aires', 'ARS', 'city', '阿根廷 布宜诺斯艾利斯 argentina buenos aires'],
  ['America/Sao_Paulo', 'BRL', 'coast', '巴西 里约 brazil rio'],
];

/** Multi-word names are matched as the text of one entry, so split them by known spaces. */
const phrases = table.map(([timeZone, currency, scene, names]) => ({
  guess: { timeZone, currency, scene },
  chinese: names.split(' ').filter((name) => /\p{Script=Han}/u.test(name)),
  latin: ` ${names
    .split(' ')
    .filter((name) => !/\p{Script=Han}/u.test(name))
    .join(' ')} `,
}));

/** What the destination says about local time, money and the picture. Works without a connection. */
export function guessPlace(text: string): PlaceGuess | undefined {
  const value = text.trim().toLowerCase();
  if (value.length < 2) return undefined;
  for (const { guess, chinese, latin } of phrases) {
    if (chinese.some((name) => value.includes(name))) return guess;
    // Compare whole phrases between commas, then single words of four letters or more.
    const parts = value.split(/[,，、·]/).map((part) => part.trim());
    if (parts.some((part) => part.length > 3 && latin.includes(` ${part} `))) return guess;
  }
  const words = value.split(/[^\p{L}]+/u).filter((word) => word.length > 3 && !vague.has(word));
  return phrases.find(({ latin }) => words.some((word) => latin.includes(` ${word} `)))?.guess;
}
/** Words that are in several place names. */
const vague = new Set([
  'united',
  'south',
  'york',
  'cape',
  'town',
  'states',
  'lake',
  'city',
  'kingdom',
]);

export const zones = () => Intl.supportedValuesOf('timeZone');
export const isZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value.length > 0;
  } catch {
    return false;
  }
};
export const isCurrency = (value: string) =>
  Intl.supportedValuesOf('currency').includes(value.toUpperCase());
