/* Draws the sixteen sample memories into one picture, four across and four down. */
import type { Lang } from '../content';
import { MEMORIES } from './arch';
import { clamp, seeded } from './math';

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

/** The size the pictures are drawn in, and how many pixels each of those units gets. */
const CELL = { w: 640, h: 400 };
const SCALE = 1.6;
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

/** A mountain range that gets paler towards its foot, as if there were mist in the valley. */
const range = (c: Ctx, top: string, foot: string, base: number, size: number, phase: number) =>
  ridge(c, fade(c, [top, foot], base - size, base + size * 1.6), base, size, phase);
/** Many small soft strokes. `at` gives the place, the size and the color of each. */
const strokes = (
  c: Ctx,
  count: number,
  seed: number,
  at: (random: () => number) => [number, number, number, number, string],
) => {
  const random = seeded(seed);
  for (let i = 0; i < count; i++) {
    const [x, y, rx, ry, color] = at(random);
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 7);
    c.fill();
  }
};
/** What makes a drawing feel like a photo: darker corners and a warm haze from the light. */
const photo = (c: Ctx, x: number, y: number, light: string) => {
  c.globalCompositeOperation = 'soft-light';
  glow(c, x, y, 420, light);
  c.globalCompositeOperation = 'multiply';
  const g = c.createRadialGradient(W / 2, H / 2, 150, W / 2, H / 2, 420);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#a9a3b4');
  fill(c, g);
  c.globalCompositeOperation = 'source-over';
};

const PAPER = '#f6f0e2';
const INK = '#16211e';
const SOFT = '#5d6963';

const pagoda = (c: Ctx) => {
  fill(c, fade(c, ['#1b2a5e', '#4a5fb0', '#c98592', '#f3a869', '#ffd9a2'], 0, 330));
  strokes(c, 46, 3, (r) => {
    const y = 40 + r() * 170;
    return [r() * W, y, 40 + r() * 110, 2 + r() * 5, `rgba(255,205,170,${0.05 + r() * 0.09})`];
  });
  glow(c, 424, 256, 260, '#ffe9c4ee');
  disc(c, 424, 256, 36, '#fff6e2');
  range(c, '#6d6299', '#d99a86', 296, 26, 1.2);
  range(c, '#43437c', '#9a7088', 326, 24, 3.1);
  range(c, '#262b58', '#4c4467', 352, 20, 0.4);
  for (let i = 0; i < 5; i++) {
    const y = 338 - i * 49;
    const w = 88 - i * 10;
    const roof = fade(c, ['#2a2747', '#0f1430'], y - 46, y - 18);
    fill(c, '#141634', 205 - w * 0.52, y - 28, w * 1.04, 34);
    for (let k = -2; k <= 2; k++) {
      bar(c, '#ffb765', 201 + k * w * 0.2, y - 19, 8, 17, 2);
      bar(c, '#ffe3ad', 203 + k * w * 0.2, y - 14, 4, 10, 2);
    }
    c.fillStyle = roof;
    c.beginPath();
    c.moveTo(205 - w - 26, y - 29);
    c.quadraticCurveTo(205 - w * 0.62, y - 26, 205 - w * 0.5, y - 45);
    c.lineTo(205 + w * 0.5, y - 45);
    c.quadraticCurveTo(205 + w * 0.62, y - 26, 205 + w + 26, y - 29);
    c.quadraticCurveTo(205 + w * 0.7, y - 18, 205 + w * 0.5, y - 19);
    c.lineTo(205 - w * 0.5, y - 19);
    c.quadraticCurveTo(205 - w * 0.7, y - 18, 205 - w - 26, y - 29);
    c.fill();
    c.strokeStyle = 'rgba(255,190,130,.55)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(205 + w * 0.5, y - 45);
    c.quadraticCurveTo(205 + w * 0.62, y - 27, 205 + w + 25, y - 29.5);
    c.stroke();
  }
  bar(c, '#171733', 203, 38, 4, 62);
  for (let k = 0; k < 5; k++) bar(c, '#171733', 199 + k * 0.6, 58 + k * 7, 12 - k * 1.2, 2.4);
  range(c, '#12142f', '#080b1e', 388, 12, 5);
  strokes(c, 420, 8, (r) => {
    const x = r() * W;
    return [
      x,
      376 + Math.sin(x / 60) * 10 + r() * 26,
      5 + r() * 13,
      4 + r() * 8,
      r() > 0.5 ? '#0b0f26' : '#161833',
    ];
  });
  photo(c, 424, 256, '#ffcf96');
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
  fill(c, fade(c, ['#0b1534', '#1e3a82', '#5f7fcf', '#a9b8e6'], 0, 212));
  strokes(c, 90, 12, (r) => [
    r() * W,
    r() * 120,
    0.8 + r() * 0.7,
    0.8 + r() * 0.7,
    `rgba(255,250,235,${0.2 + r() * 0.6})`,
  ]);
  strokes(c, 34, 4, (r) => [
    r() * W,
    130 + r() * 66,
    50 + r() * 120,
    2 + r() * 5,
    `rgba(222,228,255,${0.04 + r() * 0.08})`,
  ]);
  glow(c, 404, 104, 230, '#dfe6ffb0');
  disc(c, 404, 104, 35, '#fdf8ea');
  strokes(c, 7, 5, (r) => [
    390 + r() * 30,
    90 + r() * 30,
    4 + r() * 6,
    3 + r() * 5,
    'rgba(196,196,214,.28)',
  ]);
  range(c, '#3a529b', '#6d86c9', 208, 9, 2.2);
  fill(c, fade(c, ['#5673bb', '#24408a', '#0a1533'], 208, H), 0, 208);
  strokes(c, 900, 9, (r) => {
    const k = r() ** 1.6;
    const y = 211 + k * 190;
    return [
      r() * W,
      y,
      5 + k * 34,
      0.5 + k * 1.7,
      r() > 0.5 ? 'rgba(150,176,236,.16)' : 'rgba(8,18,52,.20)',
    ];
  });
  strokes(c, 620, 19, (r) => {
    const k = r() ** 1.5;
    const y = 211 + k * 186;
    const x = 404 + (r() + r() + r() - 1.5) * (16 + k * 100);
    return [x, y, 2 + k * 15 * r(), 0.7 + k * 2.1, `rgba(255,248,226,${0.78 - k * 0.5})`];
  });
  c.fillStyle = fade(c, ['#101a3a', '#050a1c'], 268, H);
  c.beginPath();
  c.moveTo(0, 270);
  c.bezierCurveTo(60, 262, 88, 292, 126, 318);
  c.bezierCurveTo(170, 330, 214, 330, 262, 402);
  c.lineTo(0, 402);
  c.fill();
  photo(c, 404, 104, '#cfdcff');
};
const blossom = (c: Ctx) => {
  fill(c, fade(c, ['#8fb2e8', '#c3d3f1', '#f6e3df']));
  glow(c, 560, 40, 340, '#fff4dcb0');
  /* The trees behind are out of focus. */
  const random = seeded(4);
  for (let i = 0; i < 46; i++)
    glow(
      c,
      random() * W,
      150 + random() * 270,
      34 + random() * 60,
      i % 3 ? '#f6c3cc55' : '#ffe9ea66',
    );
  c.lineCap = 'round';
  const tips: [number, number][] = [];
  const branch = (x: number, y: number, a: number, len: number, w: number) => {
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    for (const [color, width, up] of [
      ['#4b3036', w, 0],
      ['#7d5650', w * 0.42, w * 0.22],
    ] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x, y - up);
      c.quadraticCurveTo((x + x2) / 2, (y + y2) / 2 - len * 0.1 - up, x2, y2 - up);
      c.stroke();
    }
    if (w < 11)
      for (let k = 0.2; k <= 1; k += 0.27) tips.push([x + (x2 - x) * k, y + (y2 - y) * k]);
    if (w > 2.6) {
      branch(x2, y2, a - 0.44, len * 0.75, w * 0.62);
      branch(x2, y2, a + 0.36, len * 0.8, w * 0.66);
    }
  };
  branch(-10, 336, -0.4, 168, 22);
  const flower = (x: number, y: number, size: number, turn: number, tone: number) => {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.scale(1, 0.72 + tone * 0.28);
    for (let k = 0; k < 5; k++) {
      c.rotate(Math.PI * 0.4);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, size);
      g.addColorStop(0, '#ea93a6');
      g.addColorStop(0.5, tone > 0.5 ? '#fbd6da' : '#f3b6c1');
      g.addColorStop(1, tone > 0.3 ? '#fff4f2' : '#f7ced4');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(size * 0.7, -size * 0.55, size * 1.05, -size * 0.2, size * 0.86, 0);
      c.bezierCurveTo(size * 1.05, size * 0.2, size * 0.7, size * 0.55, 0, 0);
      c.fill();
    }
    disc(c, 0, 0, size * 0.13, '#c6506a');
    c.restore();
  };
  for (let i = 0; i < 430; i++) {
    const [x, y] = tips[Math.floor(random() * tips.length)]!;
    const spread = 44;
    flower(
      x + (random() + random() - 1) * spread,
      y + (random() + random() - 1) * spread,
      8 + random() * 9 + (i / 430) * 4,
      random() * 6,
      clamp(i / 430 + random() * 0.3 - 0.15),
    );
  }
  strokes(c, 26, 6, (r) => [r() * W, r() * H, 3 + r() * 4, 2 + r() * 2, 'rgba(255,232,233,.85)']);
  photo(c, 560, 40, '#fff0d8');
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
  fill(c, fade(c, ['#e9a566', '#cf7a45', '#a9552f'], 0, 340));
  /* The window, and the light that comes in through it */
  glow(c, 460, 150, 330, '#ffe2ae99');
  bar(c, '#b9683a', 318, 18, 284, 264, 10);
  c.fillStyle = fade(c, ['#fff3d2', '#ffd998', '#f7b878'], 30, 270);
  c.fillRect(330, 30, 260, 240);
  c.save();
  c.beginPath();
  c.rect(330, 30, 260, 240);
  c.clip();
  range(c, '#e9b98a', '#f3cd9d', 236, 16, 2);
  c.restore();
  fill(c, fade(c, ['#a9552f', '#8f4527'], 270, 340), 300, 270, 320, 70);
  fill(c, '#c3713f', 454, 30, 11, 240);
  fill(c, '#c3713f', 330, 144, 260, 10);
  fill(c, fade(c, ['#8a4626', '#5c2b17'], 330, H), 0, 330);
  shape(c, 'rgba(255,205,140,.30)', [
    [250, 330],
    [420, 330],
    [340, 400],
    [110, 400],
  ]);
  const fur = c.createLinearGradient(110, 0, 380, 0);
  fur.addColorStop(0, '#141522');
  fur.addColorStop(0.72, '#23212f');
  fur.addColorStop(1, '#4d3437');
  c.strokeStyle = fur;
  c.lineWidth = 25;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(330, 334);
  c.bezierCurveTo(440, 356, 452, 262, 398, 236);
  c.stroke();
  c.fillStyle = fur;
  c.beginPath();
  c.moveTo(128, 352);
  c.bezierCurveTo(118, 280, 150, 226, 226, 222);
  c.bezierCurveTo(320, 218, 372, 280, 362, 352);
  c.fill();
  c.beginPath();
  c.ellipse(178, 190, 74, 65, 0, 0, 7);
  c.fill();
  for (const [x, lean] of [
    [128, -1],
    [228, 1],
  ] as const) {
    c.fillStyle = fur;
    c.beginPath();
    c.moveTo(x - 27, 168);
    c.quadraticCurveTo(x + lean * 10 - 8, 104, x + lean * 14, 98);
    c.quadraticCurveTo(x + 22, 124, x + 27, 168);
    c.fill();
    shape(c, '#5c3a40', [
      [x - 10, 154],
      [x + lean * 11, 116],
      [x + 13, 154],
    ]);
  }
  /* Light from the window on its back and cheek */
  c.strokeStyle = 'rgba(255,196,130,.62)';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(178, 190, 70, -0.9, 0.55);
  c.stroke();
  c.beginPath();
  c.moveTo(258, 229);
  c.bezierCurveTo(330, 240, 362, 290, 361, 340);
  c.stroke();
  for (const x of [152, 206]) {
    c.fillStyle = '#ffd480';
    c.beginPath();
    c.ellipse(x, 188, 13, 11, 0, 0, 7);
    c.fill();
    c.fillStyle = '#141522';
    c.beginPath();
    c.ellipse(x + 1, 188, 4, 10, 0, 0, 7);
    c.fill();
    disc(c, x + 4, 184, 2.4, '#fff8e6');
  }
  shape(c, '#b56a68', [
    [172, 208],
    [186, 208],
    [179, 216],
  ]);
  c.lineWidth = 1.5;
  c.strokeStyle = 'rgba(255,232,205,.5)';
  for (const side of [-1, 1])
    for (const drop of [-6, 2, 10]) {
      c.beginPath();
      c.moveTo(179 + side * 26, 214 + drop * 0.4);
      c.lineTo(179 + side * 88, 208 + drop * 1.6);
      c.stroke();
    }
  photo(c, 460, 150, '#ffe0a8');
};
const mountain = (c: Ctx) => {
  fill(c, fade(c, ['#8fa6dc', '#e3c3c0', '#f8cd9b', '#fbe3bd'], 0, 290));
  strokes(c, 40, 15, (r) => [
    r() * W,
    40 + r() * 130,
    50 + r() * 110,
    2 + r() * 6,
    `rgba(255,240,224,${0.07 + r() * 0.12})`,
  ]);
  range(c, '#a6a5cc', '#ecc9b4', 262, 22, 5.4);
  const peak = (points: number[][], colors: string[]) => shape(c, fade(c, colors, 66, 350), points);
  peak(
    [[316, 66], [352, 112], [376, 128], [420, 190], [452, 214], [520, 296], [600, 372], [20, 372], [112, 288], [172, 210], [214, 180], [262, 116]],
    ['#fff4e2', '#8c96c4', '#8790bd', '#c7b1bb'],
  ); // prettier-ignore
  peak(
    [[316, 66], [352, 112], [376, 128], [420, 190], [452, 214], [520, 296], [600, 372], [372, 372], [350, 268], [326, 214], [338, 150]],
    ['#c4c1dd', '#5b6aa8', '#5a6aa3', '#a596ad'],
  ); // prettier-ignore
  /* Snow follows the ridges down. */
  shape(c, '#fff8ea', [
    [316, 66], [262, 116], [214, 180], [236, 176], [226, 216], [258, 178], [268, 208], [288, 164], [300, 226], [318, 172], [330, 194], [338, 150],
  ]); // prettier-ignore
  shape(c, '#c9cbe6', [
    [316, 66], [352, 112], [376, 128], [420, 190], [398, 182], [404, 220], [378, 180], [368, 206], [352, 166], [344, 204], [338, 150],
  ]); // prettier-ignore
  glow(c, 120, 150, 260, '#fff0cc88');
  range(c, '#5d7294', '#c5b2ae', 326, 24, 2);
  range(c, '#2f5262', '#6b8285', 356, 18, 4.4);
  strokes(c, 260, 7, (r) => {
    const x = r() * W;
    return [
      x,
      372 + Math.sin(x / 70) * 8 + r() * 26,
      3 + r() * 5,
      10 + r() * 16,
      r() > 0.5 ? '#16363b' : '#214549',
    ];
  });
  photo(c, 120, 130, '#ffe3b0');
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
  fill(c, fade(c, ['#0a1130', '#27357c', '#8a5a86', '#e08a55'], 0, 330));
  glow(c, 330, 330, 380, '#ffb06a88');
  const random = seeded(33);
  for (const [base, top, foot, lit, size] of [
    [150, '#3b3f7c', '#a96c70', 0.1, 0.8],
    [196, '#1f2658', '#4c3a5e', 0.26, 0.9],
    [250, '#0b1130', '#141534', 0.4, 1],
  ] as const)
    for (let x = -12; x < W;) {
      const w = (44 + random() * 56) * size;
      const y = base + random() * 80;
      fill(c, fade(c, [top, foot], y, H), x, y, w, H);
      if (random() > 0.6) fill(c, top, x + w * 0.45, y - 22, 2, 24);
      fill(c, 'rgba(255,190,140,.20)', x + w - 1.6, y, 1.6, H);
      const step = 11 * size;
      for (let wx = x + 7; wx < x + w - 9; wx += step)
        for (let wy = y + 11; wy < H; wy += step * 1.45)
          if (random() < lit) {
            c.fillStyle = `rgba(${random() > 0.24 ? '255,206,132' : '184,208,255'},${0.45 + random() * 0.55})`;
            c.fillRect(wx, wy, 5 * size, 7.5 * size);
          }
      x += w + 2;
    }
  photo(c, 330, 330, '#ffc48c');
};

const DRAW = [
  pagoda, boarding, email, receipt, calendar, map, sea, blossom,
  book, run, ticket, recipe, cat, mountain, bill, city,
]; // prettier-ignore

/** Draws one memory by itself. */
export const drawMemory = (canvas: HTMLCanvasElement, index: number, lang: Lang) => {
  language = lang === 'zh' ? 1 : 0;
  canvas.width = W;
  canvas.height = H;
  DRAW[index]!(canvas.getContext('2d')!);
};

export const drawAtlas = (lang: Lang) => {
  language = lang === 'zh' ? 1 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = W * 4 * SCALE;
  canvas.height = H * 4 * SCALE;
  const c = canvas.getContext('2d')!;
  c.scale(SCALE, SCALE);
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
