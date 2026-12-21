/* Draws the sixteen sample memories into one picture, four across and four down. */
import type { Lang } from '../content';
import { MEMORIES } from './arch';
import { seeded } from './math';

const WORDS = {
  pass: ['Boarding pass', '登机牌'],
  passDay: ['April 4', '4 月 4 日'],
  from: ['San Francisco', '旧金山'],
  to: ['Osaka', '大阪'],
  initial: ['K', '川'],
  hotel: ['Kamo River Inn', '鸭川旅馆'],
  booked: ['Booking confirmed', '预订已确认'],
  hello: ['We look forward to your stay.', '您好，期待您的到来。'],
  checkIn: ['Check in after 3 PM, April 5', '4 月 5 日 15:00 后可入住'],
  dinner: ['Dinner', '晚饭'],
  dish1: ['Yakitori', '烤鸡串'],
  dish2: ['Soba', '荞麦面'],
  dish3: ['Sake', '清酒'],
  total: ['Total', '合计'],
  split: ['Split four ways, ¥3,000 each', '四人平分，每人 ¥3,000'],
  month: ['April', '四月'],
  book: ['Sea Light', '海边的灯'],
  page: ['On page 86', '读到第 86 页'],
  km: ['kilometers', '公里'],
  pace: ['31 min 08 s', '31 分 08 秒'],
  show1: ['Summer', '夏夜'],
  show2: ['Night', '演奏会'],
  showDay: ['July 18, 8:00 PM', '7 月 18 日 20:00'],
  row: ['Row', '排'],
  seat: ['Seat', '座'],
  recipe: ['Mom’s braised pork', '妈妈的红烧肉'],
  step1: ['Melt sugar until amber', '冰糖炒到琥珀色'],
  step2: ['Cover the pork with wine', '黄酒没过肉'],
  step3: ['Low heat, 90 minutes', '小火一个半小时'],
  step4: ['Salt goes in last', '最后再放盐'],
  power: ['December electricity', '十二月电费'],
} as const;
let language = 0;
const t = (key: keyof typeof WORDS) => WORDS[key][language as 0 | 1];

export const CELL = { w: 640, h: 400 };
type Ctx = CanvasRenderingContext2D;
const { w: W, h: H } = CELL;
const FONT = '"WenYuan Rounded SC", "PingFang SC", "Noto Sans SC", sans-serif';

const fill = (c: Ctx, color: string | CanvasGradient, x = 0, y = 0, w = W, h = H) => {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
};
const fade = (c: Ctx, stops: string[], y0 = 0, y1 = H) => {
  const g = c.createLinearGradient(0, y0, 0, y1);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
};
const glow = (c: Ctx, x: number, y: number, r: number, color: string) => {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, `${color.slice(0, 7)}00`);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
};
const disc = (c: Ctx, x: number, y: number, r: number, color: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
};
const shape = (c: Ctx, color: string | CanvasGradient, points: number[][]) => {
  c.fillStyle = color;
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x!, y!);
  c.fill();
};
const ridge = (
  c: Ctx,
  color: string | CanvasGradient,
  base: number,
  size: number,
  phase: number,
) => {
  const points = [[0, H]];
  for (let x = 0; x <= W; x += 8)
    points.push([
      x,
      base -
        size * (0.5 * Math.sin(x / 97 + phase) + 0.3 * Math.sin(x / 41 + phase * 2.3)) -
        size * 0.12 * Math.sin(x / 13 + phase),
    ]);
  points.push([W, H]);
  shape(c, color, points);
};
const say = (
  c: Ctx,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 600,
  align: CanvasTextAlign = 'left',
) => {
  c.font = `${weight} ${size}px ${FONT}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(text, x, y);
};
const bar = (c: Ctx, color: string, x: number, y: number, w: number, h: number, r = h / 2) => {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
};

const PAPER = '#f6f0e2';
const INK = '#16211e';
const SOFT = '#5d6963';

const pagoda = (c: Ctx) => {
  fill(c, fade(c, ['#16285e', '#3a5fd0', '#f0915a', '#ffd29a'], 0, 340));
  glow(c, 420, 268, 230, '#fff0cfee');
  disc(c, 420, 262, 44, '#fff3d8');
  ridge(c, '#4a4a8c', 318, 34, 1.2);
  ridge(c, '#252f63', 350, 26, 3.1);
  c.fillStyle = '#0e1738';
  for (let i = 0; i < 5; i++) {
    const y = 330 - i * 50;
    const w = 92 - i * 10;
    c.fillRect(205 - w * 0.55, y - 28, w * 1.1, 32);
    shape(c, '#0e1738', [
      [205 - w - 24, y - 26],
      [205 - w * 0.6, y - 44],
      [205 + w * 0.6, y - 44],
      [205 + w + 24, y - 26],
      [205 + w, y - 22],
      [205 - w, y - 22],
    ]);
    for (let k = -2; k <= 2; k++) bar(c, '#ffc777', 200 + k * w * 0.2, y - 18, 9, 16, 1);
    c.fillStyle = '#0e1738';
  }
  c.fillRect(202, 34, 6, 60);
  ridge(c, '#0a1026', 384, 14, 5);
};
const boarding = (c: Ctx) => {
  fill(c, '#2d55c8');
  fill(c, PAPER, 0, 92, W, H);
  say(c, t('pass'), 36, 62, 36, '#fff8ea', 700);
  say(c, t('passDay'), W - 36, 62, 32, '#dfe7ff', 500, 'right');
  say(c, 'SFO', 36, 214, 104, INK, 700);
  say(c, 'KIX', W - 36, 214, 104, INK, 700, 'right');
  c.strokeStyle = '#2d55c8';
  c.lineWidth = 6;
  c.setLineDash([2, 15]);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(262, 190);
  c.quadraticCurveTo(320, 128, 392, 190);
  c.stroke();
  c.setLineDash([]);
  say(c, t('from'), 38, 262, 30, SOFT, 500);
  say(c, t('to'), W - 36, 262, 30, SOFT, 500, 'right');
  const random = seeded(5);
  for (let x = 36; x < W - 40; x += 5 + random() * 9) fill(c, INK, x, 300, 2 + random() * 5, 66);
};
const email = (c: Ctx) => {
  fill(c, '#fbf7ec');
  disc(c, 70, 74, 36, '#e2703a');
  say(c, t('initial'), 70, 88, 38, '#fff6e6', 700, 'center');
  say(c, t('hotel'), 124, 68, 34, INK, 700);
  say(c, t('booked'), 124, 108, 28, SOFT, 500);
  fill(c, '#e4dccb', 36, 136, W - 72, 3);
  say(c, t('hello'), 36, 192, 31, SOFT, 500);
  c.font = `700 36px ${FONT}`;
  bar(c, '#ffe0a6', 26, 220, c.measureText(t('checkIn')).width + 28, 62, 14);
  say(c, t('checkIn'), 40, 264, 36, INK, 700);
  bar(c, '#e4dccb', 36, 318, 430, 16);
  bar(c, '#e4dccb', 36, 352, 300, 16);
};
const receipt = (c: Ctx) => {
  fill(c, '#e9b06a');
  fill(c, '#fffaf0', 84, 0, 472, H);
  say(c, t('dinner'), W / 2, 66, 42, INK, 700, 'center');
  const rows = [
    [t('dish1'), '¥5,200'],
    [t('dish2'), '¥4,400'],
    [t('dish3'), '¥2,400'],
  ];
  rows.forEach(([name, cost], i) => {
    say(c, name!, 122, 130 + i * 48, 31, SOFT, 500);
    say(c, cost!, 518, 130 + i * 48, 31, SOFT, 500, 'right');
  });
  c.strokeStyle = '#b9b19f';
  c.lineWidth = 3;
  c.setLineDash([9, 9]);
  c.beginPath();
  c.moveTo(122, 258);
  c.lineTo(518, 258);
  c.stroke();
  c.setLineDash([]);
  say(c, t('total'), 122, 316, 40, INK, 700);
  say(c, '¥12,000', 518, 316, 44, INK, 700, 'right');
  say(c, t('split'), W / 2, 368, 28, '#c05a24', 600, 'center');
};
const calendar = (c: Ctx) => {
  fill(c, PAPER);
  fill(c, '#1f5a50', 0, 0, W, 92);
  say(c, t('month'), 36, 64, 44, '#fbf3e0', 700);
  for (let i = 0; i < 28; i++) {
    const x = 74 + (i % 7) * 82;
    const y = 146 + Math.floor(i / 7) * 68;
    const on = i >= 4 && i <= 10;
    if (on) disc(c, x, y - 11, 30, i === 4 ? '#e2703a' : '#f4c98d');
    say(c, String(i + 1), x, y, 31, on && i === 4 ? '#fff6e6' : INK, on ? 700 : 500, 'center');
  }
};
const map = (c: Ctx) => {
  fill(c, '#dfe6d2');
  c.lineCap = 'round';
  const road = (color: string, width: number, points: number[]) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(points[0]!, points[1]!);
    c.bezierCurveTo(points[2]!, points[3]!, points[4]!, points[5]!, points[6]!, points[7]!);
    c.stroke();
  };
  bar(c, '#b9d3a4', 40, 30, 190, 120, 34);
  bar(c, '#b9d3a4', 452, 252, 230, 190, 44);
  road('#8fb7e6', 52, [330, -20, 380, 130, 270, 250, 350, 430]);
  for (const y of [70, 176, 282, 360])
    road('#fffaf0', 17, [-10, y, 200, y - 34, 420, y + 40, 660, y]);
  for (const x of [120, 236, 470, 574])
    road('#fffaf0', 14, [x, -10, x + 20, 130, x - 24, 270, x, 410]);
  road('#e2703a', 13, [120, 316, 200, 180, 400, 300, 520, 96]);
  disc(c, 120, 316, 22, INK);
  disc(c, 520, 96, 34, '#e2703a');
  disc(c, 520, 96, 13, '#fff6e6');
};
const sea = (c: Ctx) => {
  fill(c, fade(c, ['#0c1838', '#27479a', '#7f9be4'], 0, 210));
  glow(c, 404, 104, 170, '#dfe8ffcc');
  disc(c, 404, 104, 40, '#fbf6e6');
  fill(c, fade(c, ['#33559f', '#0a1634'], 206, H), 0, 206);
  const random = seeded(9);
  for (let i = 0; i < 90; i++) {
    const y = 212 + random() * random() * 180;
    const spread = 14 + (y - 206) * 0.55;
    const x = 404 + (random() - 0.5) * 2 * spread;
    bar(
      c,
      `rgba(251,246,230,${0.75 - (y - 206) / 320})`,
      x,
      y,
      10 + random() * 40,
      3 + (y - 206) / 60,
    );
  }
  shape(c, '#070e22', [
    [0, 400],
    [0, 268],
    [70, 276],
    [120, 318],
    [206, 340],
    [260, 400],
  ]);
};
const blossom = (c: Ctx) => {
  fill(c, fade(c, ['#8fb0ee', '#d4def6', '#fbe6dc']));
  c.strokeStyle = '#4a2f36';
  c.lineCap = 'round';
  const branch = (x: number, y: number, a: number, len: number, w: number) => {
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x2, y2);
    c.stroke();
    if (w > 3) {
      branch(x2, y2, a - 0.42, len * 0.74, w * 0.64);
      branch(x2, y2, a + 0.36, len * 0.8, w * 0.68);
    }
  };
  branch(-10, 330, -0.42, 170, 24);
  const random = seeded(21);
  const colors = ['#fff1f0', '#f9c9cf', '#ef9fae', '#ffe0df'];
  for (let i = 0; i < 520; i++) {
    const k = random();
    const x = 60 + k * 560 + (random() - 0.5) * 120;
    const y = 270 - k * 150 + (random() + random() - 1) * 170;
    c.globalAlpha = 0.92;
    disc(c, x, y, 5 + random() * 13, colors[i % 4]!);
  }
  c.globalAlpha = 1;
};
const book = (c: Ctx) => {
  fill(c, '#7a3c22');
  fill(c, '#d9632f', 150, 26, 340, H);
  fill(c, '#b84e22', 150, 26, 26, H);
  disc(c, 334, 270, 84, '#ffd08a');
  shape(c, '#7a2c14', [
    [176, 400],
    [176, 330],
    [290, 268],
    [380, 330],
    [490, 286],
    [490, 400],
  ]);
  say(c, t('book'), 334, 112, 52, '#fff3da', 700, 'center');
  say(c, t('page'), 334, 160, 27, '#ffdcae', 500, 'center');
};
const run = (c: Ctx) => {
  fill(c, '#10302b');
  c.strokeStyle = '#f2a45c';
  c.lineWidth = 13;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(396, 300);
  c.bezierCurveTo(330, 210, 420, 60, 500, 92);
  c.bezierCurveTo(610, 130, 520, 200, 584, 262);
  c.bezierCurveTo(620, 330, 470, 372, 396, 300);
  c.stroke();
  disc(c, 396, 300, 19, '#fff1d6');
  say(c, '5.2', 38, 196, 142, '#fff1d6', 700);
  say(c, t('km'), 44, 250, 38, '#a8cabb', 600);
  say(c, t('pace'), 44, 332, 34, '#a8cabb', 500);
};
const ticket = (c: Ctx) => {
  fill(c, '#191430');
  fill(c, fade(c, ['#e76a35', '#f0a75c']), 34, 44, 430, 312);
  fill(c, '#fbe3bb', 474, 44, 132, 312);
  say(c, t('show1'), 66, 150, 74, '#fff6e2', 700);
  say(c, t('show2'), 66, 226, 62, '#fff6e2', 700);
  say(c, t('showDay'), 68, 312, 31, '#5a210c', 600);
  say(c, t('row'), 540, 122, 27, '#8d5a35', 500, 'center');
  say(c, '7', 540, 188, 68, INK, 700, 'center');
  say(c, t('seat'), 540, 246, 27, '#8d5a35', 500, 'center');
  say(c, '12', 540, 312, 68, INK, 700, 'center');
};
const recipe = (c: Ctx) => {
  fill(c, '#f7d77c');
  say(c, t('recipe'), 40, 82, 50, '#4a3208', 700);
  [t('step1'), t('step2'), t('step3'), t('step4')].forEach((line, i) => {
    say(c, line, 88, 158 + i * 62, 36, '#6d4e14', 500);
    disc(c, 56, 146 + i * 62, 8, '#c4692c');
  });
};
const cat = (c: Ctx) => {
  fill(c, fade(c, ['#f3b36c', '#dd7a3c']));
  fill(c, '#ffe0a8', 330, 30, 260, 240);
  fill(c, '#dd8a4a', 452, 30, 14, 240);
  fill(c, '#dd8a4a', 330, 144, 260, 12);
  fill(c, '#7d3a1c', 0, 334);
  c.fillStyle = '#1b1c2b';
  c.beginPath();
  c.ellipse(240, 302, 126, 86, 0, 0, 7);
  c.fill();
  disc(c, 176, 192, 72, '#1b1c2b');
  shape(c, '#1b1c2b', [
    [108, 184],
    [112, 94],
    [170, 134],
  ]);
  shape(c, '#1b1c2b', [
    [244, 184],
    [240, 94],
    [184, 134],
  ]);
  c.strokeStyle = '#1b1c2b';
  c.lineWidth = 27;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(340, 330);
  c.bezierCurveTo(450, 350, 450, 240, 398, 226);
  c.stroke();
  disc(c, 151, 190, 11, '#ffd88a');
  disc(c, 203, 190, 11, '#ffd88a');
};
const mountain = (c: Ctx) => {
  fill(c, fade(c, ['#f6c08a', '#f7dcb8', '#c8d4ee'], 0, 300));
  shape(c, '#4866b4', [
    [60, 400],
    [316, 70],
    [590, 400],
  ]);
  shape(c, '#fff6e6', [
    [316, 70],
    [236, 172],
    [276, 160],
    [304, 192],
    [334, 158],
    [366, 184],
    [398, 168],
  ]);
  shape(c, '#2f4a92', [
    [316, 70],
    [398, 168],
    [590, 400],
    [360, 400],
  ]);
  shape(c, '#e6dcd6', [
    [316, 70],
    [334, 158],
    [366, 184],
    [398, 168],
  ]);
  ridge(c, '#274a56', 330, 30, 2);
  ridge(c, '#122f33', 368, 22, 4.4);
};
const bill = (c: Ctx) => {
  fill(c, '#eef0ea');
  say(c, t('power'), 40, 72, 38, INK, 700);
  say(c, '¥186.40', 40, 158, 78, INK, 700);
  [90, 120, 74, 60, 86, 132, 150, 104, 70, 82, 118].forEach((h, i) =>
    bar(c, i === 10 ? '#e2703a' : '#9db8ae', 42 + i * 51, 366 - h, 32, h, 10),
  );
};
const city = (c: Ctx) => {
  fill(c, fade(c, ['#0a1030', '#28357e', '#d9724a'], 0, 380));
  const random = seeded(33);
  for (const [base, color, lit] of [
    [170, '#1b2560', 0.12],
    [226, '#0b112e', 0.42],
  ] as const)
    for (let x = -10; x < W;) {
      const w = 48 + random() * 58;
      const y = base + random() * 90;
      fill(c, color, x, y, w, H);
      for (let wx = x + 9; wx < x + w - 12; wx += 15)
        for (let wy = y + 12; wy < H; wy += 22)
          if (random() < lit) fill(c, random() > 0.3 ? '#ffce84' : '#9fc0ff', wx, wy, 7, 11);
      x += w + 3;
    }
};

const DRAW = [
  pagoda, boarding, email, receipt, calendar, map, sea, blossom,
  book, run, ticket, recipe, cat, mountain, bill, city,
]; // prettier-ignore

export const drawAtlas = (lang: Lang) => {
  language = lang === 'zh' ? 1 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = W * 4;
  canvas.height = H * 4;
  const c = canvas.getContext('2d')!;
  for (let i = 0; i < MEMORIES; i++) {
    c.save();
    c.translate((i % 4) * W, Math.floor(i / 4) * H);
    c.beginPath();
    c.rect(0, 0, W, H);
    c.clip();
    DRAW[i]!(c);
    c.restore();
  }
  return canvas;
};
