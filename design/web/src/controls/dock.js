import { icon } from '../icons.js';
import { grow, materials, scheme } from '../materials.js';
import { calm, clamp, mix, smooth, Spring } from '../motion.js';
import { drawLens, setDock, shapeOf, wake } from '../stage.js';
import { mountSegmented } from './segmented.js';

const SIZE = 64;
const TOAST_MS = 3800;

/**
 * The bottom toolbar, its add panel and the toast are one body of glass. The panel grows out of the
 * add button and the toast separates from the toolbar. Returns `toast(message)`.
 */
export const mountDock = (root, { pages, onPage, add, labels }) => {
  root.innerHTML = `
    <nav class="t-segmented t-dock-nav" aria-label="${labels.navigation}"></nav>
    <span class="t-dock-slot"></span>
    <div class="t-add">
      <button type="button" class="t-add-toggle" aria-label="${labels.add}">${icon('plus')}</button>
      <div class="t-add-panel"><p>${add.title}</p>${add.items
        .map(
          ({ text, icon: name }) =>
            `<button type="button" class="t-add-item">${icon(name)}${text}</button>`,
        )
        .join('')}</div>
    </div>
    <div class="t-toast" role="status" aria-live="polite">
      <span></span><button type="button" class="t-toast-action">${labels.undo}</button>
    </div>`;
  const find = (selector) => root.querySelector(selector);
  const nav = find('nav');
  const slot = find('.t-dock-slot');
  const addBox = find('.t-add');
  const toggle = find('.t-add-toggle');
  const panel = find('.t-add-panel');
  const toastBox = find('.t-toast');
  const toastAction = find('.t-toast-action');

  const expanded = new Spring(0, 'morph');
  let isOpen = false;
  const navigation = mountSegmented(nav, {
    items: pages,
    onChange: onPage,
    layer: 'dock',
    hidden: () => expanded.x,
  });

  /* Add panel */
  const setOpen = (open) => {
    isOpen = open;
    toggle.setAttribute('aria-expanded', open);
    toggle.setAttribute('aria-label', open ? labels.close : labels.add);
    nav.inert = open;
    panel.inert = !open;
    expanded.to(+open);
  };
  setOpen(false);
  // The panel opens under the pointer. Hover starts only after it is open and the mouse has moved,
  // otherwise an item flashes while the panel is still growing.
  let openedAt = [0, 0];
  let canHover = false;
  toggle.addEventListener('click', (event) => {
    openedAt = [event.clientX, event.clientY];
    canHover = false;
    setOpen(!isOpen);
  });
  addEventListener(
    'pointermove',
    (event) => {
      if (!isOpen || canHover || event.pointerType !== 'mouse' || expanded.x <= 0.9) return;
      canHover = Math.hypot(event.clientX - openedAt[0], event.clientY - openedAt[1]) > 6;
    },
    { passive: true },
  );
  addBox.addEventListener('pointerover', () => wake(200));
  root.querySelectorAll('.t-add-item').forEach((item, index) => {
    item.addEventListener('click', () => {
      setOpen(false);
      setTimeout(() => add.onSelect(index), calm ? 0 : 260);
    });
  });
  addEventListener('pointerdown', (event) => {
    if (isOpen && !addBox.contains(event.target)) setOpen(false);
  });
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen) return;
    setOpen(false);
    toggle.focus();
  });

  /* Highlight. DOM backgrounds are covered by glass here, so it is drawn as glass. */
  const highlight = new Spring(0, 'lead');
  let highlighted = null;
  const isItem = (element) => element.classList.contains('t-add-item');
  drawLens('dock', () => {
    const focused = root.querySelector(':focus-visible');
    const showsFocus = focused && (!isItem(focused) || (isOpen && expanded.x > 0.9));
    const target =
      (isOpen && canHover && root.querySelector('.t-add-item:hover')) ||
      (showsFocus ? focused : null);
    if (target) highlighted = target;
    if (!isOpen && !target) highlight.set(0);
    else if (highlight.target !== Number(Boolean(target))) highlight.to(Number(Boolean(target)));
    if (!highlighted || highlight.x <= 0.01) return null;
    const inset = highlighted === toggle ? -6 : isItem(highlighted) ? 0 : -4;
    return {
      ...materials.highlight(clamp(highlight.x)),
      s: [grow(shapeOf(highlighted), inset)],
    };
  });

  /* Toast */
  const shown = new Spring(0, 'morph');
  const pulled = new Spring(0, 'morph');
  let toastWidth = 0;
  let toastTimer = 0;
  let pull = null;
  let undo;
  const hideAfter = (ms) => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => shown.to(0), ms);
  };
  const toast = (message, { onUndo } = {}) => {
    undo = onUndo;
    toastBox.firstElementChild.textContent = message;
    toastAction.hidden = !onUndo;
    toastBox.style.paddingRight = onUndo ? '6px' : '22px';
    toastBox.style.width = 'max-content';
    toastWidth = Math.min(toastBox.offsetWidth, innerWidth - 32);
    if (shown.target === 1 && !calm) shown.v += 3;
    pulled.set(0);
    shown.to(1);
    hideAfter(TOAST_MS);
  };
  toastAction.addEventListener('click', () => {
    shown.to(0);
    undo?.();
  });
  toastBox.addEventListener('pointerdown', (event) => {
    if (event.target === toastAction) return;
    pull = { y: event.clientY, time: event.timeStamp };
    toastBox.setPointerCapture(event.pointerId);
    clearTimeout(toastTimer);
  });
  toastBox.addEventListener('pointermove', (event) => {
    if (!pull) return;
    const distance = event.clientY - pull.y;
    pulled.to(distance > 0 ? distance : distance / 4, 'drag');
  });
  const release = (event) => {
    if (!pull) return;
    const distance = event.clientY - pull.y;
    const speed = distance / Math.max(1, event.timeStamp - pull.time);
    pull = null;
    if (distance > 26 || speed > 0.3) shown.to(0);
    else {
      pulled.to(0, 'morph');
      hideAfter(2200);
    }
  };
  toastBox.addEventListener('pointerup', release);
  toastBox.addEventListener('pointercancel', release);

  const place = (element, [x, y, width, height]) => {
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
  };
  setDock({
    root,
    glass() {
      const amount = expanded.x;
      const open = clamp(amount);
      const grown = clamp(amount, 0, 1.08);
      const navShape = shapeOf(nav);
      const anchor = slot.getBoundingClientRect();
      const panelWidth = Math.min(330, innerWidth - 32);
      const panelHeight = panel.offsetHeight || 300;
      const width = mix(SIZE, panelWidth, grown);
      const height = mix(SIZE, panelHeight, clamp(amount * 1.04, 0, 1.08));
      const addShape = [
        mix(anchor.left, (innerWidth - panelWidth) / 2, grown),
        anchor.bottom - height,
        width,
        height,
        mix(32, 36, open),
      ];
      place(addBox, addShape);
      nav.style.opacity = 1 - smooth(0, 0.45, amount);
      panel.style.opacity = smooth(0.45, 0.95, amount);
      panel.style.visibility = amount > 0.05 ? 'visible' : 'hidden';
      panel.style.width = `${panelWidth}px`;
      toggle.firstElementChild.style.transform = `rotate(${amount * 135}deg)`;

      // While the panel is open the toolbar hides inside it.
      const bar = [
        mix(navShape[0], (innerWidth - panelWidth * 0.7) / 2, open),
        mix(navShape[1], anchor.bottom - SIZE, open),
        mix(navShape[2], panelWidth * 0.7, open),
        SIZE,
        SIZE / 2,
      ];
      const shapes = [bar, addShape];
      let blend = 16 + 44 * Math.sin(Math.PI * open);
      const visible = shown.x > 0.01 || shown.target;
      toastBox.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) {
        const progress = clamp(shown.x, 0, 1.1);
        const top = mix(navShape[1], anchor.bottom - panelHeight, open);
        const y = mix(top + 6, top - 66 + pulled.x, progress);
        const blob = mix(70, toastWidth, smooth(0.25, 1, progress));
        shapes.push([(innerWidth - blob) / 2, y, blob, 54, 27]);
        blend = Math.max(
          blend,
          16 + 44 * (1 - smooth(0.6, 1, progress)),
          16 + 30 * smooth(6, 40, pulled.x),
        );
        place(toastBox, [(innerWidth - toastWidth) / 2, y, toastWidth, 54]);
        toastBox.style.opacity = smooth(0.55, 1, progress);
      }
      return {
        ...materials.bar(),
        s: shapes,
        k: blend,
        frost: mix(1.7, 2.4, open),
        tint: scheme(
          [0.955, 0.96, 0.955, mix(0.62, 0.78, open)],
          [0.15, 0.16, 0.17, mix(0.58, 0.76, open)],
        ),
        bz: 18,
        h: 16,
        base: 3,
        ch: 0.015,
        sh: scheme(0.12, 0.34),
        shB: 28,
      };
    },
  });
  return { toast, selectPage: (index) => navigation.select(index, { notify: false }) };
};
