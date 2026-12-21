import { icon, label } from '../icons.js';
import { grow, materials } from '../materials.js';
import { calm, clamp, Spring } from '../motion.js';
import { draw, isVisible, layerOf, pressOf, shapeOf } from '../stage.js';

/** Changes a number digit by digit. Only the digits that differ move. */
export const rollNumber = (element, value, direction = 1) => {
  const text = String(value);
  const old = element.dataset.value;
  if (old === text) return;
  element.dataset.value = text;
  element.innerHTML = text
    .split('')
    .map((digit) => `<span>${digit}</span>`)
    .join('');
  if (old == null || calm) return;
  const before = old.padStart(text.length, ' ').slice(-text.length);
  const sign = direction > 0 ? 1 : -1;
  text.split('').forEach((digit, index) => {
    if (before[index] === digit) return;
    const cell = element.children[index];
    const next = document.createElement('span');
    const previous = document.createElement('em');
    next.textContent = digit;
    previous.textContent = before[index];
    cell.replaceChildren(next, previous);
    next.animate(
      [
        { transform: `translateY(${sign * 70}%)`, opacity: 0, filter: 'blur(4px)' },
        { transform: 'none', opacity: 1, filter: 'blur(0)' },
      ],
      { duration: 380, easing: 'cubic-bezier(.3,1.35,.5,1)' },
    );
    previous.animate(
      [
        { opacity: 1 },
        { transform: `translateY(${-sign * 70}%)`, opacity: 0, filter: 'blur(4px)' },
      ],
      { duration: 150, fill: 'forwards' },
    ).onfinish = () => previous.remove();
  });
};

/** A stepper. The pressed drop leans toward the number and merges with it. */
export const mountStepper = (element, { value, min, max, onChange }) => {
  const [minus, plus] = element.querySelectorAll('button');
  const count = element.querySelector('.t-count');
  const digits = element.querySelector('.t-roll');
  const bridge = new Spring(0, 'morph');
  const push = new Spring(0, 'morph');
  let current = value;
  minus.innerHTML = label(icon('minus'));
  plus.innerHTML = label(icon('plus'));
  const show = (direction) => {
    rollNumber(digits, current, direction);
    minus.disabled = current === min;
    plus.disabled = current === max;
  };
  const change = (by) => {
    current = clamp(current + by, min, max);
    show(by);
    if (!calm) {
      bridge.v += 9;
      push.v += by * 150;
    }
    onChange?.(current);
  };
  minus.addEventListener('click', () => change(-1));
  plus.addEventListener('click', () => change(1));
  show(1);
  draw(layerOf(element), () => {
    const left = shapeOf(minus);
    if (!isVisible(left)) return null;
    const middle = shapeOf(count);
    const right = shapeOf(plus);
    const pressLeft = pressOf(minus).press.x;
    const pressRight = pressOf(plus).press.x;
    const lean = clamp(push.x, -9, 9);
    middle[0] += Math.min(0, lean);
    middle[2] += Math.abs(lean);
    left[0] += pressLeft * 5;
    right[0] -= pressRight * 5;
    return {
      ...materials.button(),
      s: [middle, grow(left, pressLeft * 2.5), grow(right, pressRight * 2.5)],
      k: 20 + 26 * clamp(Math.max(pressLeft, pressRight, bridge.x)),
      glow: clamp(Math.max(pressOf(minus).glow.x, pressOf(plus).glow.x)),
    };
  });
};
