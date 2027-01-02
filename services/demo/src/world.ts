import type { WeatherCondition, WorldLandmark, WorldPhoto, WorldPlace } from '@tupa/schemas/world';
import english from '../../../apps/trip/shared/samples.en.json';
import chinese from '../../../apps/trip/shared/samples.zh-Hans.json';
import de from '../../../apps/trip/shared/sights.de.json';
import en from '../../../apps/trip/shared/sights.en.json';
import es from '../../../apps/trip/shared/sights.es.json';
import fr from '../../../apps/trip/shared/sights.fr.json';
import ja from '../../../apps/trip/shared/sights.ja.json';
import ko from '../../../apps/trip/shared/sights.ko.json';
import zhHans from '../../../apps/trip/shared/sights.zh-Hans.json';
import zhHant from '../../../apps/trip/shared/sights.zh-Hant.json';
import { PageError, SourceError, type World } from '../../../server/world/contracts';

/*
 * The world outside, made up. The real sources cost their operators money or have a limit that all
 * visitors would share, and they would learn what a visitor looks for. So nothing here asks anyone.
 */

const day = 86_400_000;
let isChinese = false;
/** The names of the sources stand on the pages, in the language of the visitor. */
export const nameSources = (locale: string) => void (isChinese = locale.startsWith('zh'));
const say = (english: string, chinese: string) => (isChinese ? chinese : english);
const sights = { en, zh: zhHans, zhHant, de, es, fr, ja, ko } as Record<
  string,
  Record<string, WorldLandmark>
>;
const about = {
  get source() {
    return say('Sample weather', '示例天气');
  },
  sourceUrl: 'https://tupa.one',
};
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The same words always give the same number, from 0 up to 1. */
function dice(...words: (string | number)[]) {
  let state = 2166136261;
  for (const letter of words.join(' ')) state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
  state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d);
  state = Math.imul(state ^ (state >>> 12), 0x297a2d39);
  return ((state ^ (state >>> 15)) >>> 0) / 2 ** 32;
}

/** Colder far from the equator and in winter. Dry days come more often than wet ones. */
function weatherOf(latitude: number, longitude: number, on: string) {
  const place = [latitude.toFixed(1), longitude.toFixed(1)];
  const year = (Date.parse(on) - Date.parse(`${on.slice(0, 4)}-01-20`)) / day / 365;
  const season = -Math.cos(year * 2 * Math.PI) * Math.sign(latitude || 1);
  const far = Math.abs(latitude);
  const middle = 29 - far * 0.42 + season * Math.min(12, far * 0.3) + dice(...place, on) * 6 - 3;
  const luck = dice('sky', ...place, on);
  const wet: WeatherCondition = middle < 2 ? 'snow' : luck > 0.96 ? 'thunder' : 'rain';
  const condition: WeatherCondition =
    luck < 0.34
      ? 'clear'
      : luck < 0.58
        ? 'partly-cloudy'
        : luck < 0.72
          ? 'cloudy'
          : luck < 0.77
            ? 'fog'
            : luck < 0.84 && wet === 'rain'
              ? 'drizzle'
              : wet;
  return {
    day: on,
    high: Math.round(middle + 4),
    low: Math.round(middle - 4),
    condition,
  };
}

const trips = [...english, ...chinese];
/** Without capitals and accents, so that Reykjavik finds Reykjavík. */
const bare = (words: string) =>
  words.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase().trim();
/** The place of an example gets its photo. Any other place keeps the drawn picture. */
const photos = trips.flatMap(({ photo, destination, place }) =>
  photo ? [{ photo: photo as WorldPhoto, names: [place.name, destination].map(bare) }] : [],
);
const known: WorldPlace[] = trips.flatMap(({ plans = [] }) =>
  (plans as { title: string; place?: string; latitude?: number; longitude?: number }[]).flatMap(
    ({ title, place, latitude, longitude }) =>
      // A way from one place to another is no place.
      latitude === undefined || longitude === undefined || title.includes('→')
        ? []
        : [{ name: title, ...(place && { detail: place }), latitude, longitude }],
  ),
);

/** Euros for one unit. Close to real ones, but fixed. */
const euros: Record<string, number> = {
  ...{ EUR: 1, USD: 0.86, GBP: 1.15, JPY: 0.0056, CNY: 0.121, CHF: 1.07, ISK: 0.0069, MAD: 0.093 },
  ...{ AUD: 0.56, BRL: 0.16, CAD: 0.62, HKD: 0.11, INR: 0.0096, KRW: 0.00059, MXN: 0.047 },
  ...{ NZD: 0.5, SEK: 0.091, SGD: 0.67, THB: 0.027, TWD: 0.028 },
};

const airports = {
  TPE: ['Taiwan Taoyuan', 'Taipei', 25.0777, 121.2328, 'Asia/Taipei'],
  KIX: ['Kansai International', 'Osaka', 34.432, 135.2304, 'Asia/Tokyo'],
  LHR: ['Heathrow', 'London', 51.47, -0.4543, 'Europe/London'],
  LIS: ['Humberto Delgado', 'Lisbon', 38.7742, -9.1342, 'Europe/Lisbon'],
  KEF: ['Keflavík', 'Reykjavík', 63.985, -22.6056, 'Atlantic/Reykjavik'],
  CPH: ['Copenhagen', 'Copenhagen', 55.618, 12.6508, 'Europe/Copenhagen'],
} as const;
const airport = (code: keyof typeof airports, on: string, time: string) => {
  const [name, city, latitude, longitude, timeZone] = airports[code];
  return { airport: name, code, city, latitude, longitude, timeZone, day: on, time };
};
const routes = [
  ['TPE', 'KIX', '08:20', '12:05'],
  ['LHR', 'LIS', '07:35', '10:20'],
  ['LHR', 'KEF', '12:50', '15:55'],
  ['LHR', 'CPH', '09:15', '12:10'],
] as const;

export const sampleWorld: World = {
  photos: {
    get name() {
      return say('Sample photos', '示例照片');
    },
    async search(query) {
      // The apps ask for "Kyoto" or "Kyoto Japan". A country alone names no place in it.
      const words = `${bare(query)} `;
      return photos
        .filter(({ names }) => names.some((name) => words.startsWith(`${name} `)))
        .map(({ photo }) => photo);
    },
  },
  places: {
    get name() {
      return say('Sample places', '示例地点');
    },
    async search({ q, language, latitude, longitude }) {
      const words = q.toLowerCase();
      const found = known.filter(({ name }) => name.toLowerCase().includes(words)).slice(0, 5);
      // What only the family knows is on no map, as with a real one.
      if (/grandma|birthday|外婆|奶奶|生日/.test(words)) return [];
      if (found.length || latitude === undefined || longitude === undefined) return found;
      // Somewhere in the same town, and always at the same spot.
      const nearby = language.startsWith('zh') ? '示例地点，就在附近' : 'Sample place nearby';
      return [
        {
          name: q,
          detail: nearby,
          latitude: latitude + (dice(q) - 0.5) * 0.04,
          longitude: longitude + (dice('east', q) - 0.5) * 0.05,
        },
      ];
    },
  },
  weather: {
    get name() {
      return say('Sample weather', '示例天气');
    },
    async at(latitude, longitude) {
      // The sun is at its highest there now, or this many hours away from it.
      const local = Date.now() + (longitude / 15) * 3_600_000;
      const hour = new Date(local).getUTCHours();
      const days = Array.from({ length: 10 }, (_, i) =>
        weatherOf(latitude, longitude, dayOf(local + (i - 1) * day)),
      );
      const { high, low, condition } = days[1]!;
      const warmth = Math.max(0, Math.cos(((hour - 14) / 24) * 2 * Math.PI));
      return {
        now: {
          temperature: Math.round(low + (high - low) * warmth),
          condition,
          daylight: hour >= 7 && hour < 18,
        },
        days,
        ...about,
      };
    },
    async days(latitude, longitude, start, end) {
      const days = [];
      const now = dayOf(Date.now());
      for (let time = Date.parse(start); time <= Date.parse(end); time += day) {
        const on = dayOf(time);
        const kind = on < now ? ('measured' as const) : ('usual' as const);
        days.push({ ...weatherOf(latitude, longitude, on), kind });
      }
      return { days, ...about };
    },
  },
  landmarks: {
    get name() {
      return say('Sample sights', '示例景点');
    },
    async find({ name, language }) {
      const own = /^zh-(Hant|TW|HK|MO)/.test(language)
        ? sights.zhHant
        : sights[language.slice(0, 2)];
      return own?.[name] ?? Object.values(sights).find((one) => name in one)?.[name] ?? null;
    },
  },
  rates: {
    get name() {
      return say('Sample rates', '示例汇率');
    },
    async between({ from, to, start, end }) {
      const rate = (euros[from] ?? 0) / (euros[to] ?? Infinity);
      const days = [];
      for (let time = Date.parse(start); rate && time <= Date.parse(end); time += day)
        days.push({ day: dayOf(time), rate: rate * (0.995 + dice(from, to, time) / 100) });
      return { days, source: say('Sample rates', '示例汇率'), sourceUrl: about.sourceUrl };
    },
  },
  pages: {
    get name() {
      return say('Sample pages', '示例网页');
    },
    async read({ url, as }) {
      if (as === 'picture') throw new PageError('page_missing');
      const { hostname, pathname } = new URL(url);
      const words = decodeURIComponent(pathname.split('/').filter(Boolean).at(-1) ?? '')
        .replace(/\.\w+$/, '')
        .replace(/[-_+]+/g, ' ')
        .replace(/[<>&]/g, '')
        .trim();
      const title = words ? words[0]!.toUpperCase() + words.slice(1) : hostname;
      const text = say(
        `<p>This demo asks nobody outside of your browser, so it did not go to ${hostname}.</p>
         <p>On a server of your own the article stands here instead: its text and its pictures, without the menus, the notes about cookies and the advertisements around them. It stays when the site changes or goes away, and you can read it without a connection.</p>
         <p>Try the rest with this page. Choose a few words to mark them, change the size of the letters, or say that you have read it.</p>`,
        `<p>这个演示不会访问浏览器以外的任何地方，所以它没有去 ${hostname}。</p>
         <p>在你自己的服务器上，这里就是那篇文章：只有它的文字和图片，没有菜单、弹窗和广告。原来的网站改版或者关闭以后，它还在这里，没有网络也能读。</p>
         <p>其他功能都可以用这一页试试：选中几个字来划线，调一调文字的大小，或者告诉它你已经读完了。划过的线会收在一起，想起其中一个词的时候，用搜索就能找到它。</p>`,
      );
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><article><h1>${title}</h1>${text}</article></body></html>`;
      return { url, type: 'text/html; charset=utf-8', body: new Response(html).body! };
    },
  },
  flights: {
    get name() {
      return say('Sample flights', '示例航班');
    },
    async find({ number, day: on }) {
      const [from, to, leaves, lands] = routes[Math.floor(dice(number) * routes.length)]!;
      const flight = { from: airport(from, on, leaves), to: airport(to, on, lands) };
      return {
        items: [{ number, airline: say('Sample Airways', '示例航空'), ...flight }],
        source: say('Sample flights', '示例航班'),
        sourceUrl: about.sourceUrl,
      };
    },
  },
};

const refuse = () => Promise.reject(new SourceError(503));
/** Every source is set up, and none of them answers today. */
export const brokenWorld: World = Object.fromEntries(
  Object.entries(sampleWorld).map(([id, source]) => [
    id,
    {
      get name() {
        return source.name;
      },
      search: refuse,
      at: refuse,
      days: refuse,
      find: refuse,
      between: refuse,
      read: () => Promise.reject(new PageError('page_unreachable')),
    },
  ]),
);
