import { isDark, onSchemeChange } from '@tupa/controls';
import type { WeatherCondition } from '@tupa/schemas/world';
import { useEffect, useRef } from 'react';

const HEIGHT = 150;
const FRAME = 1000 / 24;
const falls = { drizzle: 22, rain: 46, thunder: 46, snow: 46 } as const;

type Shade = 'warm' | 'mist' | 'cold';
/** Light on a dark card, and a tint on a light one. These are colors of the sky, not of the app. */
const palettes = {
  dark: { warm: '255 206 128', mist: '255 255 255', cold: '140 214 255', drop: 'rgb(214 238 255)' },
  light: { warm: '255 176 64', mist: '112 138 152', cold: '84 146 184', drop: 'rgb(64 112 146)' },
};
/** A soft round light. Drawing one picture at many sizes is far cheaper than many gradients, and every day shares it. */
const lit = new Map<string, HTMLCanvasElement>();
function light(color: string) {
  const made = lit.get(color);
  if (made) return made;
  const picture = document.createElement('canvas');
  picture.width = picture.height = 128;
  const context = picture.getContext('2d')!;
  const fade = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, alpha] of [
    [0, 1],
    [0.42, 0.38],
    [1, 0],
  ] as const)
    fade.addColorStop(at, `rgb(${color} / ${alpha})`);
  context.fillStyle = fade;
  context.fillRect(0, 0, 128, 128);
  lit.set(color, picture);
  return picture;
}

/** Nobody has touched the page for this long, so its skies come to rest. */
const REST_AFTER = 9000;
/** They slow down before they stop, so nobody notices the rest. */
const SLOWING = 3000;
const TOUCHES = ['scroll', 'pointermove', 'pointerdown', 'wheel', 'keydown'] as const;
/**
 * One clock for all skies of a page, which each paint with its seconds. It stops when nobody has touched
 * the page for a while or a sheet covers it, and goes on where it stood.
 */
const skies = new Set<(seconds: number) => void>();
const clock = { seconds: 0, last: 0, restAt: 0, request: 0, pause: 0 };
function tick(now: number) {
  clock.request = 0;
  const pace = Math.min(1, (clock.restAt - now) / SLOWING);
  if (pace <= 0 || document.querySelector('dialog[open]')) return;
  clock.seconds += (Math.min(100, now - clock.last) / 1000) * pace;
  clock.last = now;
  for (const paint of skies) paint(clock.seconds);
  clock.pause = window.setTimeout(ask, FRAME - 8);
}
function ask() {
  clock.pause = 0;
  if (skies.size) clock.request = requestAnimationFrame(tick);
}
const touch = () => {
  clock.restAt = performance.now() + REST_AFTER;
  if (!clock.request && !clock.pause) ask();
};
function drift(paint: (seconds: number) => void) {
  if (!skies.size)
    for (const name of TOUCHES) addEventListener(name, touch, { capture: true, passive: true });
  skies.add(paint);
  touch();
}
function stand(paint: (seconds: number) => void) {
  if (skies.delete(paint) && !skies.size)
    for (const name of TOUCHES) removeEventListener(name, touch, { capture: true });
}

/**
 * The weather of a day, very faint, at the top of its card: sun light with drifting dust, banks of
 * cloud, rain or snow. Each `seed`, such as the date, gives its own sky. It only moves while it can
 * be seen and somebody uses the page, and stands still for people who prefer less motion.
 */
export function DaySky({ condition, seed }: { condition: WeatherCondition; seed: string }) {
  const element = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = element.current!;
    const context = canvas.getContext('2d');
    if (!context) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const number = [...seed].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
    /** Always the same for one day, and unlike the day next to it. */
    const vary = (n: number) => {
      const value = Math.sin(number * 12.9898 + n * 78.233) * 43758.5453;
      return value - Math.floor(value);
    };
    const phase = vary(2) * 6.28;
    const sunny = condition === 'clear' || condition === 'partly-cloudy';
    const drops = condition in falls ? falls[condition as keyof typeof falls] : 0;

    let lights: Record<Shade, HTMLCanvasElement>;
    let drop = '';
    let strength = 1;
    const readColors = () => {
      const { warm, mist, cold, ...rest } = palettes[isDark() ? 'dark' : 'light'];
      lights = { warm: light(warm), mist: light(mist), cold: light(cold) };
      drop = rest.drop;
      strength = isDark() ? 1 : 1.35;
    };

    let width = 0;
    const measure = () => {
      const scale = Math.min(2, devicePixelRatio);
      width = canvas.clientWidth;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(HEIGHT * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
    };
    const glow = (shade: Shade, x: number, y: number, radius: number, alpha: number, flat = 1) => {
      context.globalAlpha = Math.max(0, Math.min(1, alpha * strength));
      context.drawImage(
        lights[shade],
        x - radius,
        y - radius * flat,
        radius * 2,
        radius * 2 * flat,
      );
    };

    const paintSun = (t: number) => {
      const x = width * (0.42 + 0.48 * vary(0));
      const y = -16 - vary(1) * 18 + 4 * Math.sin(t * 0.35 + phase);
      const breath = Math.sin(t * 0.34 + phase);
      glow('warm', x, y, 160 + breath * 6, 0.34);
      glow('warm', x, y, 76, 0.26);
      // What a lens makes of the sun, in a row across the card.
      const direction = 0.16 + vary(7) * 0.62 + breath * 0.05;
      for (let i = 0; i < 5; i++) {
        const far = 42 + vary(11 + i) * 76;
        const alpha = 0.08 + 0.05 * Math.sin(phase + i * 1.31 + t * 0.57);
        glow('warm', x - direction * far, y + far, 2 + vary(33 + i) * 9, alpha);
      }
      for (let i = 0; i < 12; i++) {
        const f = vary(i + 45);
        glow(
          'warm',
          x + f * 146 - 73 + 5 * Math.sin(t * 0.51 + i),
          5 + vary(i + 90) * 76 + 4 * Math.cos(t * 0.35 + i),
          1.4 + f * 1.6,
          0.24 + 0.2 * Math.sin(t * 0.84 + i),
        );
      }
    };
    const paintClouds = (t: number) => {
      const low = condition === 'fog' ? 26 : 12;
      for (let layer = 0; layer < 3; layer++) {
        const depth = layer + 1;
        const x = width * (0.62 + vary(8 + layer) * 0.26) + Math.sin(t * 0.19 * depth + phase) * 14;
        const y = 11 + depth * low + (sunny ? 19 : 0);
        for (let i = 0; i < 6; i++) {
          const spread = condition === 'fog' ? 44 : 22;
          const radius = 29 + vary(20 + i) * 24 + (condition === 'fog' ? 22 : 0);
          glow(
            'mist',
            x + (i - 3) * spread,
            y + vary(i + layer * 10) * 12,
            radius,
            sunny ? 0.16 : 0.13,
            0.44,
          );
        }
      }
    };
    const paintFall = (t: number) => {
      const snow = condition === 'snow';
      context.strokeStyle = drop;
      context.lineCap = 'round';
      for (let i = 0; i < drops; i++) {
        const near = vary(i + 60);
        const way = (t * (snow ? 0.16 : 0.78) * (0.7 + near) + vary(i + 120)) % 1;
        const length = snow ? 0.1 : 4 + near * 7;
        const x =
          width * (0.36 + vary(i + 180) * 0.64) -
          (way - 0.5) * 9 +
          (snow ? Math.sin(t * 0.9 + i) * 4 : 0);
        const y = 8 + way * 122;
        context.globalAlpha = Math.min(
          1,
          (0.14 + near * 0.26) * Math.sin(way * Math.PI) * strength,
        );
        context.lineWidth = snow ? 1.6 + near * 2 : 0.7 + near * 0.6;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x - 0.09 * length, y + length);
        context.stroke();
      }
    };
    const paint = (t: number) => {
      context.clearRect(0, 0, width, HEIGHT);
      if (sunny) paintSun(t);
      else glow(drops ? 'cold' : 'mist', width * 0.78, 16, 150, 0.24);
      if (condition !== 'clear') paintClouds(t);
      if (drops) paintFall(t);
      if (condition === 'thunder') {
        // Far away: two soft flashes, then a long quiet.
        const since = (t + phase) % 7;
        const flash = Math.max(0, 1 - Math.abs(since - 0.2) * 7, 0.7 - Math.abs(since - 0.5) * 5);
        glow('mist', width * 0.72, 20, 130, flash * 0.4, 0.7);
      }
    };

    let visible = false;
    /** A long trip has many days below the screen, which cost nothing until they are seen. */
    let measured = false;
    const show = () => {
      if (!measured) measure();
      measured = true;
      draw(clock.seconds);
    };
    // Never starts at the same moment as another day.
    const draw = (seconds: number) => paint((calm.matches ? 0 : seconds) + vary(3) * 40);
    const start = () => {
      stand(draw);
      if (!visible) return;
      show();
      if (!calm.matches) drift(draw);
    };
    readColors();
    const sizes = new ResizeObserver(() => {
      measured = false;
      if (visible) show();
    });
    sizes.observe(canvas);
    const views = new IntersectionObserver(([entry]) => {
      visible = entry!.isIntersecting;
      start();
    });
    views.observe(canvas);
    calm.addEventListener('change', start);
    const removeScheme = onSchemeChange(() => {
      readColors();
      start();
    });
    return () => {
      stand(draw);
      sizes.disconnect();
      views.disconnect();
      calm.removeEventListener('change', start);
      removeScheme();
    };
  }, [condition, seed]);
  return (
    <span className="a-day-sky" aria-hidden="true">
      <canvas ref={element} />
    </span>
  );
}
