import { icon, label } from '../icons.js';
import { colors, grow, materials } from '../materials.js';
import { calm, clamp, Spring } from '../motion.js';
import { draw, layerOf, now, onFrame, pressOf, shapeOf, wake } from '../stage.js';

/** Replaces a button's content while its width eases to fit. */
export const morphLabel = (button, html) => {
  const width = button.offsetWidth;
  const old = button.querySelector('.t-label');
  if (old) {
    old.className = '';
    old.style.cssText = 'position:absolute;display:inline-flex;align-items:center;gap:8px';
    old.animate([{ opacity: 1 }, { opacity: 0, filter: 'blur(4px)', transform: 'scale(.9)' }], {
      duration: calm ? 1 : 140,
      fill: 'forwards',
    }).onfinish = () => old.remove();
  }
  button.insertAdjacentHTML('beforeend', label(html));
  button.animate([{ width: `${width}px` }, { width: `${button.offsetWidth}px` }], {
    duration: calm ? 1 : 460,
    easing: 'cubic-bezier(.3,1.35,.5,1)',
  });
  button.lastElementChild.animate(
    [
      { opacity: 0, filter: 'blur(4px)', transform: 'scale(.9)' },
      { opacity: 1, filter: 'blur(0)', transform: 'none' },
    ],
    { duration: calm ? 1 : 220, delay: calm ? 0 : 60, fill: 'backwards', easing: 'ease-out' },
  );
};

/** A button that shows progress while `action` runs, then confirms. */
export const mountAsyncButton = (button, { idle, busy, done, action }) => {
  let running = false;
  button.innerHTML = label(idle);
  button.addEventListener('click', async () => {
    if (running) return;
    running = true;
    button.setAttribute('aria-busy', 'true');
    morphLabel(button, `<i class="t-spinner"></i>${busy}`);
    let succeeded = true;
    try {
      await action();
    } catch {
      succeeded = false;
    }
    button.removeAttribute('aria-busy');
    if (succeeded) {
      morphLabel(button, icon('check', 't-draw') + done);
      wake(600);
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    morphLabel(button, idle);
    running = false;
    wake(600);
  });
};

const HOLD_MS = 900;

/** A destructive action that needs a long press. Liquid fills the button while it is held. */
export const mountHoldButton = (button, { text, onConfirm }) => {
  const fill = new Spring(0, 'morph');
  button.innerHTML = label(`${icon('trash')}<span class="t-hold-text">${text}</span>`);
  const words = button.querySelector('.t-hold-text');
  const symbol = button.querySelector('svg');
  let timer = 0;
  let started = 0;
  const cancel = () => {
    clearTimeout(timer);
    timer = 0;
    fill.to(0, 'lead');
  };
  const begin = () => {
    if (timer) return;
    started = performance.now();
    timer = setTimeout(() => {
      cancel();
      onConfirm();
    }, HOLD_MS + 20);
    wake();
  };
  button.addEventListener('pointerdown', begin);
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) {
    button.addEventListener(type, cancel);
  }
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  button.addEventListener('keydown', (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) begin();
  });
  onFrame(() => {
    if (!timer) return;
    fill.set(clamp((performance.now() - started) / HOLD_MS));
    wake();
  });
  draw(layerOf(button), () => {
    const shape = grow(shapeOf(button), pressOf(button).press.x * 3.5);
    const idle = fill.x < 0.005;
    const edge = idle ? -1000 : shape[0] + fill.x * (shape[2] + 10);
    const box = symbol.getBoundingClientRect();
    // The label turns white exactly where the liquid has passed.
    words.style.setProperty('--f', `${edge - words.getBoundingClientRect().left}px`);
    symbol.style.color = edge > box.left + box.width / 2 ? '#fff' : '';
    if (idle) return null;
    return {
      inset: 1,
      tint: materials.button().tint,
      s: [shape],
      lq: { x: edge, s: 5 * Math.sin(now() * 9), p: now() * 9, c: colors.dangerFill() },
    };
  });
};
