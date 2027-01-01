import { addDays, daysBetween } from '@tupa/app-web/time';

/**
 * A day that comes back every year: month and day, and the year of the first one where somebody knows
 * it. A lunar one is counted in the Chinese calendar, and so is its year.
 */
export interface Yearly {
  month: number;
  day: number;
  year?: number | undefined;
  lunar?: boolean | undefined;
}

const two = (value: number) => String(value).padStart(2, '0');
const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
/** The longest that a month gets. */
export const longestMonth = (month: number, lunar = false) =>
  lunar ? 30 : month === 2 ? 29 : [4, 6, 9, 11].includes(month) ? 30 : 31;

/**
 * The Chinese calendar from 1900 to 2100, five signs for each year: which months have 30 days, which
 * month comes twice, and how many days after January 21 the year begins. The calendar inside browsers
 * is a day off in some months, such as at the new year of 2027, whose new moon is minutes before
 * midnight. Two published tables agree on every day of this one.
 */
const table =
  '0tmfm29idu1enc50nh3e212rv13dzv0c21i1sn6y0xrvd03adu1k85u0qhid26q051907f0f1d71vfsd10ju306161' +
  '1n2jt0waky2ccya1en1h0kor1213km165km098z91snh00xsix064ya1k9le0qequ23vor1907r0f0za1vhi213d90' +
  '091ah1n1ah0tg2b29j0z1elgr0hysb1yai51663u0c3851sof80xrux03b0z1k8t10ntil23vp2190a50hup61vgdu' +
  '10lgl0945m1pvm20tk0l26pw71elhy0krzp1yaj9166du0c0px1sp0l0xqve00lg71hfob0qmoq23vqi190fd0hv0y' +
  '1yamq10kyt06fyj1n1vv0tm0b26obx1bsdp0ks4p21489167pu0c3l11sopx0zm192cc461he460nk5123w0l1912h' +
  '0hwgi1yb9u13ehy0679y1k8rb0tm1i29hlm1bsnp0ko21212yx166c3098vf1pu0b0uyjf039zu1hene0nuqd26q3o' +
  '1btjd0f2j71vhcl10jsd06dnx1k8tx0tsiy29i361en510kvnu2145m167it0c20e1pu1i0uylx03a2a1k82a0nlwl' +
  '23w2t18zez0ezrr1somj10jtm067di1n23t0u5hu29j6a1emn90kv2j1yaff13ctn09c2j1pu3x0uyqy03b6a1k9ea' +
  '0qo8523x9h1907p0f1d91vg6u0xqr9067xm1n2rt0wh3m29jte1en1i0krx21yafr13cuu0961h1pufp0xr2h00lub' +
  '1hevn0ntij23vor1672z0f1i21vgbu10l0l06g5m1n22y0tn6d29j111bsbx0hyul1yaid1665m096zp1pvol0xs96' +
  '03hqt1hg2e0nuby23vpy190ad0f1ki1vglu10lnp097ii1k80b0qr9z26oq31bsd70hyvq1yane166he0c2ed1pv7p' +
  '0uykr00gpn1hei3';
const tableStart = 1900;
const tableEnd = 2100;

interface LunarMonth {
  month: number;
  /** The second time of a month that comes twice. */
  leap: boolean;
  first: string;
  days: number;
}
const read = new Map<number, LunarMonth[]>();
/** The months of a lunar year, empty outside the table. */
function monthsOf(year: number) {
  const known = read.get(year);
  if (known) return known;
  const months: LunarMonth[] = [];
  if (year >= tableStart && year <= tableEnd) {
    const at = (year - tableStart) * 5;
    const signs = Number.parseInt(table.slice(at, at + 5), 36);
    const twice = (signs >> 13) & 15;
    let first = addDays(`${year}-01-21`, signs >> 17);
    for (let index = 0; index < (twice ? 13 : 12); index++) {
      const isAfter = twice > 0 && index >= twice;
      const days = (signs >> index) & 1 ? 30 : 29;
      months.push({
        month: isAfter ? index : index + 1,
        leap: index === twice && isAfter,
        first,
        days,
      });
      first = addDays(first, days);
    }
  }
  read.set(year, months);
  return months;
}
export function lunarOf(day: string) {
  const year = Number(day.slice(0, 4));
  const isBefore = day < (monthsOf(year)[0]?.first ?? day);
  const lunarYear = isBefore ? year - 1 : year;
  const month = monthsOf(lunarYear).findLast(({ first }) => first <= day);
  if (!month) throw new RangeError(`No lunar calendar for ${day}`);
  return {
    year: lunarYear,
    month: month.month,
    day: daysBetween(month.first, day) + 1,
    leap: month.leap,
  };
}

/**
 * The day in the calendar that everyone knows, for a lunar year. A month with 29 days ends one day
 * early, and in a year with the month twice the first one counts.
 */
function fromLunar(year: number, month: number, day: number) {
  const found = monthsOf(year).find((one) => one.month === month);
  return found ? addDays(found.first, Math.min(day, found.days) - 1) : '';
}

/** The day in this year of its own calendar. February 29 is kept on the 28th in other years. */
export function dayIn({ month, day, lunar }: Yearly, year: number) {
  if (lunar) return fromLunar(year, month, day);
  const last = month === 2 && !isLeap(year) ? 28 : longestMonth(month);
  return `${year}-${two(month)}-${two(Math.min(day, last))}`;
}

export interface Occurrence {
  day: string;
  /** Days from now. */
  left: number;
  /** How many years it has been then. Unknown without a year, or before the first one. */
  years?: number;
}
/** The next time, which may be today. */
export function nextTime(yearly: Yearly, now: string): Occurrence {
  const first = yearly.lunar ? lunarOf(now).year : Number(now.slice(0, 4));
  for (let year = first; ; year++) {
    const day = dayIn(yearly, year);
    if (day < now) continue;
    // What begins in the future has its first day then.
    if (yearly.year && year < yearly.year) continue;
    const years = yearly.year ? year - yearly.year : 0;
    return { day, left: daysBetween(now, day), ...(years > 0 && { years }) };
  }
}

/** The very first day, such as the day of birth. */
export const firstDay = (yearly: Yearly) => (yearly.year ? dayIn(yearly, yearly.year) : undefined);

/** Whether this day exists, such as February 30, and a year that anyone could remember. */
export const isDay = ({ month, day, year, lunar }: Yearly) =>
  month >= 1 &&
  month <= 12 &&
  day >= 1 &&
  day <= longestMonth(month, lunar) &&
  (!year ||
    (year >= (lunar ? tableStart : 1850) &&
      year <= tableEnd &&
      (lunar || month !== 2 || day < 29 || isLeap(year))));

/** `1993-06-18`, or `--06-18` where nobody knows the year, as address books write it. */
export const writeDay = ({ month, day, year }: Yearly) =>
  `${year ?? '-'}-${two(month)}-${two(day)}`;
export function parseDay(text: unknown, lunar = false): Yearly | undefined {
  const [, year, month, day] = /^(\d{4}|-)-(\d\d)-(\d\d)/.exec(String(text)) ?? [];
  if (!year) return undefined;
  const found = {
    month: Number(month),
    day: Number(day),
    ...(year !== '-' && { year: Number(year) }),
    ...(lunar && { lunar }),
  };
  return isDay(found) ? found : undefined;
}

/** The next round number of days that someone is old, such as 10,000, if it comes soon. */
export function roundDays(born: string, now: string, within = 200) {
  const old = daysBetween(born, now);
  if (old < 0) return undefined;
  const count = Math.max(1, Math.ceil(old / 1000)) * 1000;
  return count - old <= within ? { count, day: addDays(now, count - old) } : undefined;
}

const signs = Array.from('一二三四五六七八九十');
/** A lunar day as Chinese writes it, such as 八月 and 十五. */
export function lunarNames(month: number, day: number, isTraditional = false) {
  const months = ['正', ...signs.slice(1), '冬', isTraditional ? '臘' : '腊'];
  const [tens, ones] = [Math.floor(day / 10), day % 10];
  const name = ones
    ? ['初', '十', '廿'][tens]! + signs[ones - 1]!
    : ['初十', '二十', '三十'][tens - 1]!;
  return [`${months[month - 1]}月`, name] as const;
}

/** Whether the sun stands above a place, close enough for a picture of it. */
export function isSunUp(
  { latitude, longitude }: { latitude?: number | undefined; longitude?: number | undefined },
  at: Date,
) {
  if (latitude === undefined || longitude === undefined) return undefined;
  const turn = Math.PI / 180;
  const days = at.getTime() / 86_400_000;
  // How far the earth leans toward the sun, from the 81st day of the year on.
  const lean = 23.44 * turn * Math.sin(((days - 79) / 365.2422) * 2 * Math.PI);
  const hour = ((days % 1) * 360 + longitude - 180) * turn;
  const height =
    Math.sin(latitude * turn) * Math.sin(lean) +
    Math.cos(latitude * turn) * Math.cos(lean) * Math.cos(hour);
  return height > Math.sin(-0.8 * turn);
}
