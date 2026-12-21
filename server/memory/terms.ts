import { withoutCalendarTerms } from './events';
import { normalize } from '../records/records';

// A small offline vocabulary. Operators can add concepts without changing the search engine.
const concepts = [
  [
    'driving test',
    'drive test',
    'behind-the-wheel',
    'behind the wheel',
    'road test',
    'dmv',
    '考驾照',
    '驾照考试',
    '驾照',
    '路考',
    '駕照',
  ],
  ['appointment', '预约', '預約'],
  ['san francisco', '旧金山', '舊金山', '三藩市', 'golden gate bridge', '金门大桥', '金門大橋'],
  ['flight', '航班', '机票', '登机'],
  ['hotel', '酒店', '住宿'],
  ['receipt', '收据', '发票'],
  ['workout', '健身', '锻炼'],
  ['bridge', '桥', '橋'],
  ['beach', '海滩', '沙滩'],
  ['sunset', '日落', '夕阳'],
];
export function tokens(text: string) {
  const words = normalize(text).match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu) ?? [];
  return words.flatMap((w) =>
    /^\p{Script=Han}/u.test(w) && w.length > 1
      ? Array.from(w.slice(1), (_, i) => w.slice(i, i + 2))
      : [w],
  );
}
const stopWords = new Set([
  'a',
  'the',
  'of',
  'my',
  'i',
  'is',
  'what',
  'when',
  'at',
  'on',
  'time',
  'tomorrow',
  'today',
  '明天',
  '今天',
  '几点',
  '我明',
  '天的',
  '我的',
]);
export function expanded(q: string, extra: string[][] = []) {
  const words = tokens(withoutCalendarTerms(q));
  const phrases = new Set<string>();
  const related = new Set<string>();
  // Use the same tokens as the index. Match the longest alias first so a place
  // name doesn't also expand a shorter generic word inside it.
  const matches = new Map<number, { length: number; groups: string[][] }>();
  for (const group of [...concepts, ...extra]) {
    for (const alias of group) {
      const parts = tokens(alias);
      if (!parts.length) continue;
      for (let i = words.indexOf(parts[0]!); i >= 0; i = words.indexOf(parts[0]!, i + 1)) {
        if (!parts.every((word, j) => words[i + j] === word)) continue;
        const previous = matches.get(i);
        if (!previous || parts.length > previous.length)
          matches.set(i, { length: parts.length, groups: [group] });
        else if (parts.length === previous.length) previous.groups.push(group);
      }
    }
  }
  for (let i = 0; i < words.length;) {
    const match = matches.get(i);
    if (match) {
      phrases.add(words.slice(i, i + match.length).join(' '));
      for (const group of match.groups) for (const alias of group) related.add(alias);
      i += match.length;
    } else {
      const word = words[i++]!;
      if (!stopWords.has(word)) phrases.add(word);
    }
  }
  for (const alias of related) {
    const phrase = tokens(alias).join(' ');
    if (phrase) phrases.add(phrase);
  }
  return {
    match: [...phrases]
      .slice(0, 35)
      .map((t) => '"' + t + '"')
      .join(' OR '),
    embedding: [q, ...related].join(' ').slice(0, 1600),
  };
}
export interface Part {
  anchor: string;
  excerpt: string;
  vector?: number[];
}
export function recordParts(payload: Record<string, unknown>) {
  const parts: Part[] = [];
  function visit(v: unknown, key: string) {
    if (parts.length >= 28) return;
    if (typeof v === 'string' || typeof v === 'number') {
      const text = String(v).trim();
      for (let i = 0; i < text.length && parts.length < 28; i += 1400) {
        parts.push({
          anchor: key.slice(0, 160) + ':' + parts.length,
          excerpt: text.slice(i, i + 1500),
        });
      }
    } else if (v && typeof v === 'object') {
      for (const [field, value] of Object.entries(v))
        if (field !== 'assetId') visit(value, key + '.' + field);
    }
  }
  visit(payload, 'payload');
  return parts;
}
