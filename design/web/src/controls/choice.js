import { icon } from '../icons.js';
import { materials } from '../materials.js';
import { smooth, Spring } from '../motion.js';
import { draw, isVisible, layerOf, shapeOf } from '../stage.js';

const DOT = 12;

/** Checkboxes. The box fills and the tick is written in one motion. Pure CSS after markup. */
export const mountChecklist = (element, { items }) => {
  element.classList.add('t-checklist');
  element.innerHTML = items
    .map(
      ({ text, checked }) =>
        `<label class="t-choice"><input type="checkbox" ${checked ? 'checked' : ''}>` +
        `<span class="t-box">${icon('check')}</span><span class="t-text">${text}</span></label>`,
    )
    .join('');
};

/** Radio buttons that share one dot, which flows to the new choice. */
export const mountRadioGroup = (element, { name, items, selected = 0, onChange }) => {
  element.classList.add('t-radio-group');
  element.innerHTML = items
    .map(
      (text, index) =>
        `<label class="t-choice"><input type="radio" name="${name}" ${index === selected ? 'checked' : ''}>` +
        `<span class="t-box"></span><span class="t-text">${text}</span></label>`,
    )
    .join('');
  const inputs = [...element.querySelectorAll('input')];
  const boxes = [...element.querySelectorAll('.t-box')];
  const top = new Spring(selected, 'lead');
  const bottom = new Spring(selected, 'lead');
  let current = selected;
  element.addEventListener('change', (event) => {
    const index = inputs.indexOf(event.target);
    const down = index > current;
    current = index;
    bottom.to(index, down ? 'lead' : 'trail');
    top.to(index, down ? 'trail' : 'lead');
    onChange?.(index);
  });
  draw(layerOf(element), () => {
    const first = shapeOf(boxes[0]);
    if (!isVisible(first)) return null;
    const step = boxes.length > 1 ? shapeOf(boxes[1])[1] - first[1] : 0;
    const inset = (first[3] - DOT) / 2;
    const from = first[1] + inset + top.x * step;
    const to = first[1] + inset + DOT + bottom.x * step;
    const length = Math.max(to - from, DOT);
    const width = DOT * (1 - 0.45 * smooth(16, 90, length));
    const x = first[0] + first[2] / 2 - width / 2;
    return { ...materials.dot(), s: [[x, Math.min(from, to - DOT), width, length, DOT / 2]] };
  });
};

/** Toggle tags. Their width stays the same, so a selection never reflows the row. */
export const mountChips = (element, { items, onChange }) => {
  element.innerHTML = items
    .map(
      ({ text, selected }) =>
        `<button type="button" class="t-chip" aria-pressed="${Boolean(selected)}">` +
        `<span class="t-tick">${icon('check')}</span><span class="t-chip-text">${text}</span></button>`,
    )
    .join('');
  [...element.children].forEach((chip, index) => {
    chip.addEventListener('click', () => {
      const selected = chip.getAttribute('aria-pressed') !== 'true';
      chip.setAttribute('aria-pressed', selected);
      onChange?.(index, selected);
    });
  });
};
