import { lens } from '../materials.js';
import { calm, clamp, smooth, Spring } from '../motion.js';
import { drawLens, layerOf, shapeOf } from '../stage.js';

const PADDING = 4;

/**
 * One choice out of a few. The leading edge of the selection arrives first and the trailing edge
 * follows. The selection can also be dragged. On a <nav> it marks the current page instead.
 */
export const mountSegmented = (
  element,
  { items, selected = 0, onChange, layer = layerOf(element), hidden = () => 0 },
) => {
  const isNav = element.tagName === 'NAV';
  const count = items.length;
  element.innerHTML = items
    .map((html) => `<button type="button" ${isNav ? '' : 'role="radio"'}>${html}</button>`)
    .join('');
  const buttons = [...element.children];
  const left = new Spring(selected, 'lead');
  const right = new Spring(selected + 1, 'lead');
  const lifted = new Spring(0, 'lift');
  let current = selected;
  let drag = null;
  let moved = false;
  let timer = 0;

  const mark = () => {
    buttons.forEach((button, index) => {
      const on = index === current;
      if (!isNav) {
        button.setAttribute('aria-checked', on);
        button.tabIndex = on ? 0 : -1;
      } else if (on) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
  };
  const moveTo = (from, to) => {
    const shift = from + to - left.target - right.target;
    const forward = shift > 2e-4;
    const backward = shift < -2e-4;
    right.to(to, backward ? 'trail' : 'lead');
    left.to(from, forward ? 'trail' : 'lead');
  };
  const select = (index, { notify = true, lift = true } = {}) => {
    const changed = index !== current;
    current = index;
    mark();
    moveTo(index, index + 1);
    if (!changed) return;
    if (lift && !calm) {
      lifted.to(1);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!drag) lifted.to(0);
      }, 230);
    }
    if (notify) onChange?.(index);
  };
  const positionOf = (event) => {
    const box = element.getBoundingClientRect();
    return ((event.clientX - box.left) / box.width) * count;
  };

  element.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    moved = false;
    const position = positionOf(event);
    const onSelected = position >= current && position < current + 1;
    drag = { x: event.clientX, offset: onSelected ? position - current - 0.5 : 0, onSelected };
    if (onSelected) lifted.to(1);
  });
  addEventListener('pointermove', (event) => {
    if (!drag) return;
    if (!moved && drag.onSelected && Math.abs(event.clientX - drag.x) > 5) {
      moved = true;
      element.setPointerCapture(event.pointerId);
    }
    if (!moved) return;
    let center = positionOf(event) - drag.offset;
    // Resist past either end.
    if (center < 0.5) center = 0.5 - (0.5 - center) ** 0.6 * 0.12;
    if (center > count - 0.5) center = count - 0.5 + (center - count + 0.5) ** 0.6 * 0.12;
    moveTo(center - 0.5, center + 0.5);
    const index = clamp(Math.round(center - 0.5), 0, count - 1);
    if (index !== current) {
      current = index;
      mark();
      onChange?.(index);
    }
  });
  const release = () => {
    if (!drag) return;
    drag = null;
    if (moved) moveTo(current, current + 1);
    clearTimeout(timer);
    timer = setTimeout(() => lifted.to(0), moved ? 90 : 160);
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      if (moved) moved = false;
      else select(index);
    });
  });
  if (!isNav) {
    element.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const index = (current + step + count) % count;
      select(index);
      buttons[index].focus();
    });
  }

  drawLens(layer, () => {
    const [x, y, width, height] = shapeOf(element);
    const cell = width / count;
    let from = x + left.x * cell + PADDING;
    let to = x + right.x * cell - PADDING;
    if (to - from < 20) {
      const middle = (from + to) / 2;
      from = middle - 10;
      to = middle + 10;
    }
    // A stretched selection gets slightly thinner, like a pulled drop.
    const stretch = clamp((to - from) / (cell - 2 * PADDING), 0.5, 2);
    const thickness = (height - 2 * PADDING) * (1 - 0.1 * clamp(stretch - 1));
    const inDock = layer === 'dock';
    const item = lens(
      [from, y + height / 2 - thickness / 2, to - from, thickness, thickness / 2],
      lifted.x,
      inDock ? { out: 4, opacity: 0.9 } : {},
    );
    if (inDock) item.op = 1 - smooth(0, 0.4, hidden());
    return item;
  });
  mark();
  return { select };
};
