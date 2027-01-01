import type { IconName } from '@tupa/controls';
import words from '../../shared/words.json';
import type { Rhythm } from './model';

// One line that a person wrote becomes a habit with its rhythm. It runs on the device, so it answers
// while someone types, and nothing is sent anywhere.

export interface Reading {
  /** The words that are left. */
  title: string;
  /** What the line says about how often. */
  rhythm?: Rhythm;
  /** Rarer than once a week, which this app cannot keep. */
  rare?: true;
}

const escape = (word: string) => word.replace(/[.*?^${}()|[\]]/g, '\\$&');
const anyOf = (list: readonly string[]) =>
  `(?:${[...list]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')})`;
/** Words in Latin letters stand alone. Others touch their neighbors. */
const alone = (inner: string) =>
  `(?<![\\p{Script=Latin}\\p{N}])${inner}(?![\\p{Script=Latin}\\p{N}])`;
const isLatin = /[\p{Script=Latin}\d]/u;

const numbers = new Map(words.numbers.flatMap((names, at) => names.map((name) => [name, at + 1])));
const byScript = (latin: boolean) =>
  `(?:\\d{1,2}|${anyOf([...numbers.keys()].filter((name) => isLatin.test(name[0]!) === latin))})`;
const [count, countCjk] = [byScript(true), byScript(false)];
const numberOf = (text: string) => numbers.get(text.toLowerCase()) ?? (Number(text) || 1);
const once = 'once|twice|einmal|zweimal|dreimal|viermal|fünfmal|sechsmal|siebenmal|achtmal';

const week = new RegExp(
  alone(
    `(?:(${once})|(${count})\\s*${anyOf(words.times)})\\s*(?:${words.week.map(escape).join('|')})`,
  ),
  'iu',
);
const weekCjk = new RegExp(
  `${anyOf(words.weekCjk)}\\s*(${countCjk})\\s*${anyOf(words.timesCjk)}`,
  'iu',
);
/** 每周跑步三次: what is done stands between the week and the number. */
const weekAround = new RegExp(
  `${anyOf(words.weekCjk)}(?![一二三四五六日天末月火水木金土])([^\\d]{1,12}?)(${countCjk})\\s*(?:次|回|趟|遍|번|회)`,
  'iu',
);
const amount = new RegExp(
  `${alone(`(?:(${once})|(${count})\\s*${anyOf(words.units)})`)}(?:\\s*d[’'])?`,
  'iu',
);
const amountCjk = new RegExp(`(${countCjk})\\s*${anyOf(words.unitsCjk)}`, 'iu');
const plain = (latin: readonly string[], others: readonly string[] = []) =>
  new RegExp([alone(anyOf(latin)), ...(others.length ? [anyOf(others)] : [])].join('|'), 'iu');
const daily = plain(words.day, words.dayCjk);
const part = plain(Object.keys(words.parts));
const workdays = plain(words.workdays, words.workdaysCjk);
const weekend = plain(words.weekend, words.weekendCjk);
const rare = plain(
  words.rare.filter((word) => isLatin.test(word[0]!)),
  words.rare.filter((word) => !isLatin.test(word[0]!)),
);

const names = words.weekdays.map((list) => `(?:${anyOf(list)}s?)`);
const anyDay = `(?:${names.join('|')})`;
const on = anyOf(words.weekdayOn);
const and = `\\s*(?:(?:${words.and.join('|')})\\s*)+(?:${on}\\s+)?`;
const dayList = new RegExp(alone(`((?:${on}\\s+)+)?(${anyDay}(?:${and}${anyDay})*)`), 'iu');
const chinese = '日天一二三四五六';
const zhDays =
  /(?:每|逢)?(?:个|個)?(?:周|週|星期|礼拜|禮拜)[一二三四五六日天](?:[、，,和跟及与與\s]*(?:周|週|星期|礼拜|禮拜)?[一二三四五六日天](?![次天个個点點]))*/u;
const jaDays =
  /(?:毎週\s*)?[月火水木金土日]曜日?(?:[、・,と\s]*[月火水木金土日]曜日?)*(?:に|は)?|毎週\s*[月火水木金土日]+(?:に)?/u;
const koDays =
  /(?:매주\s*)?[월화수목금토일]요일(?:[,과와\s]*[월화수목금토일]요일)*(?:마다|에)?|매주\s*[월화수목금토일]{1,7}(?=\s|$)/u;

/** What stands at the edges once the words about the rhythm are gone. */
const tidy = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/^[\s,，、。.:：;–—-]+|[\s,，、。:：;–—-]+$/gu, '')
    .replace(/\s+([,，.])/g, '$1')
    // Japanese particles that have lost their word.
    .replace(/^[はにの](?=[\p{Script=Han}\p{Script=Katakana}])|(?<=\p{L})を$/gu, '');
const upper = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function readSentence(text: string): Reading {
  let rest = text.normalize('NFC');
  const take = (pattern: RegExp) => {
    const found = pattern.exec(rest);
    // Something else keeps its place, so that no two words become one.
    if (found) {
      const [before, after] = [
        rest.slice(0, found.index),
        rest.slice(found.index + found[0].length),
      ];
      rest =
        isLatin.test(before.at(-1) ?? '') && isLatin.test(after[0] ?? '')
          ? `${before} ${after}`
          : before + after;
    }
    return found;
  };
  const finish = (rhythm?: Rhythm): Reading => {
    const left = tidy(rest);
    // “Every day” alone is no habit yet.
    return { title: left ? upper(left) : text.trim(), ...(rhythm && { rhythm }) };
  };
  if (!text.trim()) return { title: '' };
  if (rare.test(rest)) return { title: text.trim(), rare: true };

  const around = weekCjk.test(rest) ? null : weekAround.exec(rest);
  if (around) {
    rest = rest.replace(around[0], around[1]!);
    const times = numberOf(around[2]!);
    return finish(times < 7 ? { times, count: 1 } : { count: 1 });
  }
  const often = take(week) ?? take(weekCjk);
  if (often) {
    const times = numberOf(often[1] ?? often[2]!);
    return finish(times < 7 ? { times, count: 1 } : { count: 1 });
  }

  let days: number[] | undefined;
  let isSaid = false;
  if (take(workdays)) days = [1, 2, 3, 4, 5];
  else if (take(weekend)) days = [0, 6];
  else {
    const found = dayList.exec(rest);
    // “Sunday roast” names a dish. “Every Sunday”, “Sundays” and a list say when.
    const isWhen =
      found &&
      (found[1] ||
        /s$/i.test(found[2]!) ||
        names.filter((name) => new RegExp(alone(name), 'iu').test(found[2]!)).length > 1 ||
        !rest.slice(found.index + found[0].length).trim());
    if (isWhen) {
      take(dayList);
      days = names.flatMap((name, day) =>
        new RegExp(alone(name), 'iu').test(found[2]!) ? [day] : [],
      );
    } else {
      const zh = take(zhDays);
      const ja = zh ? null : take(jaDays);
      const ko = zh || ja ? null : take(koDays);
      if (zh)
        days = Array.from(zh[0].replace(/星期|礼拜|禮拜/g, '')).flatMap((one) => {
          const at = chinese.indexOf(one);
          return at < 0 ? [] : [Math.max(0, at - 1)];
        });
      // The sun of 曜日 is no Sunday.
      if (ja)
        days = Array.from(ja[0].replace(/曜日?/g, '')).flatMap((one) =>
          '日月火水木金土'.includes(one) ? ['日月火水木金土'.indexOf(one)] : [],
        );
      if (ko)
        days = Array.from(ko[0].replace(/요일|매주|에/g, '')).flatMap((one) =>
          '일월화수목금토'.includes(one) ? ['일월화수목금토'.indexOf(one)] : [],
        );
    }
    if (!days) {
      isSaid = Boolean(take(daily));
      // The morning says more than how often, so it stays in the name.
      rest = rest.replace(part, (said) => {
        isSaid = true;
        return (words.parts as Record<string, string>)[said.toLowerCase()] ?? said;
      });
    }
  }
  const much = isSaid || days ? (take(amount) ?? take(amountCjk)) : null;
  const count = much ? Math.min(99, numberOf(much[1] ?? much[2]!)) : 1;
  if (!isSaid && !days) return finish();
  return finish({
    count,
    ...(days && new Set(days).size < 7 && { days: [...new Set(days)].sort((a, b) => a - b) }),
  });
}

const icons = Object.entries(words.icons) as [IconName, string[]][];
/** The picture that fits the words best: shoes for a run, a cup for water. */
export function iconOf(title: string): IconName | undefined {
  const text = ` ${title.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ')} `;
  let best: { icon: IconName; length: number } | undefined;
  for (const [icon, names] of icons)
    for (const name of names) {
      const isIn = text.includes(isLatin.test(name[0]!) ? ` ${name} ` : name);
      if (isIn && name.length > (best?.length ?? 0)) best = { icon, length: name.length };
    }
  return best?.icon;
}
