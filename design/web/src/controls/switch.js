import { colors, lens, materials } from '../materials.js';
import { calm, clamp, mix, Spring } from '../motion.js';
import { draw, drawLens, isVisible, layerOf, now, shapeOf } from '../stage.js';

const THUMB = 34;

/** A switch. Liquid flows in and pushes the thumb across. The thumb can also be dragged. */
export const mountSwitch = (element, { onChange } = {}) => {
  const isOn = () => element.getAttribute('aria-checked') === 'true';
  const start = isOn() ? 1 : 0;
  const left = new Spring(start, 'lead');
  const right = new Spring(start, 'lead');
  const fill = new Spring(start, 'morph');
  const lifted = new Spring(0, 'lift');
  let startX = null;
  let dragged = false;

  const set = (on) => {
    const changed = on !== isOn();
    element.setAttribute('aria-checked', on);
    right.to(+on, on ? 'lead' : 'trail');
    left.to(+on, on ? 'trail' : 'lead');
    fill.to(+on, 'morph');
    if (changed) onChange?.(on);
  };
  element.addEventListener('pointerdown', (event) => {
    startX = event.clientX;
    dragged = false;
    lifted.to(1);
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener('pointermove', (event) => {
    if (startX == null) return;
    if (Math.abs(event.clientX - startX) > 6) dragged = true;
    if (!dragged) return;
    const box = element.getBoundingClientRect();
    const position = clamp((event.clientX - box.left - THUMB / 2) / (box.width - THUMB));
    for (const spring of [left, right, fill]) spring.to(position, 'drag');
  });
  const release = () => {
    if (startX == null) return;
    startX = null;
    if (dragged) set(right.target > 0.5);
    setTimeout(() => lifted.to(0), dragged ? 60 : 200);
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('click', () => {
    if (dragged) {
      dragged = false;
      return;
    }
    if (!calm) lifted.to(1);
    set(!isOn());
    setTimeout(() => {
      if (startX == null) lifted.to(0);
    }, 200);
  });

  const layer = layerOf(element);
  draw(layer, () => {
    const shape = shapeOf(element);
    if (!isVisible(shape)) return null;
    const edge = shape[0] - 14 + fill.x * (shape[2] + 28);
    const tilt = clamp(fill.v * 1.6, -14, 14);
    return {
      ...materials.track(),
      s: [shape],
      lq: { x: edge, s: tilt, p: now() * 5, c: colors.accent() },
    };
  });
  drawLens(layer, () => {
    const [x, y, width, height] = shapeOf(element);
    const travel = width - THUMB - 8;
    const from = x + 4 + left.x * travel;
    const to = x + 4 + THUMB + right.x * travel;
    const on = clamp(fill.x);
    const off = colors.warmWhite();
    return lens(
      [Math.min(from, to - 20), y + 4, Math.max(20, to - from), height - 8, (height - 8) / 2],
      lifted.x,
      {
        out: 6,
        color: colors.onAccent().map((value, i) => mix(off[i], value, on)),
        opacity: 0.97,
        bz: 15,
        h: 20,
        mag: 0.05,
      },
    );
  });
};
