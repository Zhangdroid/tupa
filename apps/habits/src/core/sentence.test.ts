import { describe, expect, it } from 'vite-plus/test';
import { iconOf, readSentence } from './sentence';

/** The title, and the rhythm as `3/w`, `×8`, `1,4` for days, or nothing. */
const short = (line: string) => {
  const { title, rhythm, rare } = readSentence(line);
  if (rare) return `${title} | rare`;
  if (!rhythm) return title;
  const { days, times, count } = rhythm;
  return [title, times ? `${times}/w` : days ? days.join() : 'day', count > 1 && `x${count}`]
    .filter(Boolean)
    .join(' | ');
};

describe('one line says what and how often', () => {
  it.each([
    ['Read', 'Read'],
    ['Read every day', 'Read | day'],
    ['read daily', 'Read | day'],
    ['Read 30 pages every day', 'Read 30 pages | day'],
    ['Run 3 times a week', 'Run | 3/w'],
    ['Run three times a week', 'Run | 3/w'],
    ['Gym 4x a week', 'Gym | 4/w'],
    ['Gym 4x/week', 'Gym | 4/w'],
    ['Swim twice a week', 'Swim | 2/w'],
    ['Call Mum once a week', 'Call Mum | 1/w'],
    ['Drink 8 glasses of water a day', 'Drink water | day | x8'],
    ['Water 8 times a day', 'Water | day | x8'],
    ['Brush teeth twice a day', 'Brush teeth | day | x2'],
    ['Stretch every morning', 'Stretch in the morning | day'],
    ['No phone at night', 'No phone at night'],
    ['Yoga every Monday and Thursday', 'Yoga | 1,4'],
    ['Yoga on Mondays, Wednesdays and Fridays', 'Yoga | 1,3,5'],
    ['Yoga Mon, Wed, Fri', 'Yoga | 1,3,5'],
    ['Call Grandma every Sunday', 'Call Grandma | 0'],
    ['Call Grandma on Sundays', 'Call Grandma | 0'],
    ['Sunday roast', 'Sunday roast'],
    ['Go to bed before 11 on weekdays', 'Go to bed before 11 | 1,2,3,4,5'],
    ['Long walk every weekend', 'Long walk | 0,6'],
    ['Every day: meditate', 'Meditate | day'],
    ['Pay the rent every month', 'Pay the rent every month | rare'],
    ['Every day', 'Every day | day'],
    // Chinese
    ['每天读书', '读书 | day'],
    ['每天读书三十分钟', '读书三十分钟 | day'],
    ['每天喝8杯水', '喝水 | day | x8'],
    ['每天喝八杯水', '喝水 | day | x8'],
    ['喝水 每天8杯', '喝水 | day | x8'],
    ['每周跑步三次', '每周跑步三次 → 跑步 | 3/w'],
    ['一周跑三次步', '一周跑三次步 → 跑步 | 3/w'],
    ['跑步 每周3次', '跑步 | 3/w'],
    ['一周三次健身', '健身 | 3/w'],
    ['每周健身两次', '每周健身两次 → 健身 | 2/w'],
    ['每周一和周四瑜伽', '瑜伽 | 1,4'],
    ['周一三五游泳', '游泳 | 1,3,5'],
    ['每周日给奶奶打电话', '给奶奶打电话 | 0'],
    ['工作日十一点前睡觉', '十一点前睡觉 | 1,2,3,4,5'],
    ['周末散步', '散步 | 0,6'],
    ['每天早上拉伸', '早上拉伸 | day'],
    ['每晚写日记', '每晚写日记'],
    ['一天刷两次牙', '刷牙 | day | x2'],
    ['每月交房租', '每月交房租 | rare'],
    ['每週運動四次', '每週運動四次 → 運動 | 4/w'],
    // Japanese
    ['毎日読書', '読書 | day'],
    ['週3回ランニング', 'ランニング | 3/w'],
    ['週に3回走る', '走る | 3/w'],
    ['ランニング 週2回', 'ランニング | 2/w'],
    ['毎日水を8杯飲む', '水を飲む | day | x8'],
    ['毎週月曜日と木曜日にヨガ', 'ヨガ | 1,4'],
    ['月・水・金にジム', '月・水・金にジム'],
    ['平日は早寝', 'は早寝 → 早寝 | 1,2,3,4,5'],
    // Korean
    ['매일 책 읽기', '책 읽기 | day'],
    ['일주일에 세 번 달리기', '달리기 | 3/w'],
    ['주 3회 운동', '운동 | 3/w'],
    ['매일 물 8잔 마시기', '물 마시기 | day | x8'],
    ['매주 월요일과 목요일 요가', '요가 | 1,4'],
    // German, French, Spanish
    ['Jeden Tag lesen', 'Lesen | day'],
    ['Dreimal pro Woche laufen', 'Laufen | 3/w'],
    ['3 Mal die Woche laufen', 'Laufen | 3/w'],
    ['8 Gläser Wasser am Tag trinken', 'Wasser trinken | day | x8'],
    ['Montags und donnerstags Yoga', 'Yoga | 1,4'],
    ['Jeden Morgen dehnen', 'Morgens dehnen | day'],
    ['Lire tous les jours', 'Lire | day'],
    ['Courir trois fois par semaine', 'Courir | 3/w'],
    ['Boire 8 verres d’eau par jour', 'Boire eau | day | x8'],
    ['Yoga le lundi et le jeudi', 'Yoga | 1,4'],
    ['Leer todos los días', 'Leer | day'],
    ['Correr 3 veces a la semana', 'Correr | 3/w'],
    ['Beber 8 vasos de agua al día', 'Beber agua | day | x8'],
    ['Yoga los lunes y jueves', 'Yoga | 1,4'],
  ])('%s', (line, wanted) => {
    expect(short(line)).toBe(wanted.split(' → ').at(-1));
  });
  it('finds a picture for the words', () => {
    expect(iconOf('Read before bed')).toBe('books');
    expect(iconOf('睡前读书')).toBe('books');
    expect(iconOf('Drink water')).toBe('cup');
    expect(iconOf('每周跑步')).toBe('shoe');
    expect(iconOf('Something else')).toBeUndefined();
  });
});
