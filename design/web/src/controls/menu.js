import { icon } from '../icons.js';
import { materials, scheme } from '../materials.js';
import { clamp, mix, smooth, Spring } from '../motion.js';
import { addMenu, onFrame, shapeOf } from '../stage.js';

/** A menu that flows out of its button and then separates from it. */
export const mountMenu = (element, { items, selected = 0, onChange }) => {
  const button = element.querySelector('.t-button');
  const list = element.querySelector('.t-menu-list');
  const value = element.querySelector('[data-value]');
  const progress = new Spring(0, 'morph');
  let isOpen = false;
  value.textContent = items[selected].text;
  list.innerHTML = items
    .map(
      ({ text, icon: name }, index) =>
        `<button type="button" role="menuitemradio" tabindex="-1" aria-checked="${index === selected}">` +
        `${icon(name)}<span>${text}</span>${icon('check', 't-menu-check')}</button>`,
    )
    .join('');
  const options = [...list.children];
  const setOpen = (open) => {
    if (open === isOpen) return;
    isOpen = open;
    button.setAttribute('aria-expanded', open);
    progress.to(+open, open ? 'morph' : 'lead');
  };

  button.addEventListener('click', (event) => {
    setOpen(!isOpen);
    // Opened from the keyboard: move focus into the list once it is visible.
    if (isOpen && !event.detail) {
      requestAnimationFrame(() => requestAnimationFrame(() => options[0].focus()));
    }
  });
  options.forEach((option, index) => {
    option.addEventListener('click', () => {
      options.forEach((other) => other.setAttribute('aria-checked', other === option));
      value.textContent = items[index].text;
      setOpen(false);
      button.focus({ preventScroll: true });
      onChange?.(index);
    });
  });
  list.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = options.indexOf(document.activeElement);
    options[(index + step + options.length) % options.length].focus();
  });
  list.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !element.contains(event.relatedTarget)) setOpen(false);
  });
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen) return;
    setOpen(false);
    button.focus();
  });
  addEventListener('pointerdown', (event) => {
    if (!element.contains(event.target)) setOpen(false);
  });

  onFrame(() => {
    const amount = progress.x;
    list.style.visibility = amount > 0.02 && (isOpen || amount > 0.3) ? 'visible' : 'hidden';
    list.style.opacity = smooth(0.35, 0.95, amount);
    list.style.pointerEvents = isOpen ? 'auto' : 'none';
  });
  const isLive = () => isOpen || progress.x >= 0.01;
  addMenu({
    root: element,
    isLive,
    highlight() {
      const option =
        isOpen && progress.x > 0.6 && list.querySelector('button:hover,button:focus-visible');
      return option ? [{ ...materials.highlight(), s: [shapeOf(option)] }] : [];
    },
    glass() {
      element.toggleAttribute('data-notext', isLive());
      if (!isLive()) return [];
      const from = shapeOf(button);
      const box = list.getBoundingClientRect();
      const amount = clamp(progress.x, 0, 1.1);
      const top = mix(from[1], box.top, smooth(0, 0.8, amount));
      const bottom = mix(from[1] + from[3], box.bottom, amount);
      const width = from[2] * (1 - Math.sin(Math.PI * clamp(amount)) * 0.05);
      const height = Math.max(40, bottom - top);
      const surface = [from[0] + (from[2] - width) / 2, top, width, height, mix(25, 27, amount)];
      const hiddenTop = Math.max(0, top - box.top);
      const hiddenBottom = Math.max(0, box.bottom - top - height);
      list.style.clipPath = `inset(${hiddenTop}px 4px ${hiddenBottom}px 4px round 25px)`;
      return [
        {
          ...materials.bar(),
          frost: 2.2,
          tint: scheme([0.955, 0.96, 0.955, 0.78], [0.15, 0.16, 0.17, 0.74]),
          s: [surface, from],
          k: 46 * (1 - smooth(0.55, 1, amount)) * smooth(0, 0.12, amount) + 1,
          bz: 20,
          h: 26,
        },
      ];
    },
  });
};
