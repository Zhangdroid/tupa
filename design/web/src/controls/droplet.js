import { scheme } from '../materials.js';
import { calm, clamp, Spring } from '../motion.js';
import { drawLens, onFrame, wake } from '../stage.js';

const FOLLOW = { duration: 0.22, bounce: 0.08 };
const SETTLE = { duration: 0.7, bounce: 0.35 };
const ARRIVE = { duration: 1.7, bounce: 0.05 };

/** A free glass drop that magnifies the title beneath it. Drag it, or focus it and use the arrows. */
export const mountDroplet = (element, { container, title }) => {
  const x = new Spring(0, 'morph');
  const y = new Spring(0, 'morph');
  const grip = new Spring(0, 'lift');
  let drag = null;
  let untouched = true;
  const size = () => element.offsetWidth;
  const home = () => {
    const text = title.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    return [
      Math.min(text.right - box.left - size() * 0.72, box.width - size() * 0.8),
      text.top - box.top + text.height / 2 - size() / 2,
    ];
  };
  const goHome = () => {
    const [left, top] = home();
    x.set(left);
    y.set(top);
  };
  element.style.width = element.style.height = `${clamp(innerWidth * 0.17, 104, 176)}px`;
  goHome();
  document.fonts.ready.then(
    () => {
      if (!untouched) return;
      goHome();
      if (!calm) {
        x.set(-size() * 0.4);
        x.config = ARRIVE;
        x.target = home()[0];
      }
      wake(400);
    },
    () => {},
  );
  addEventListener('resize', () => {
    if (untouched) goHome();
    else x.to(clamp(x.target, -20, container.offsetWidth - size() + 20));
  });
  element.addEventListener('pointerdown', (event) => {
    untouched = false;
    drag = [event.clientX - x.x, event.clientY - y.x];
    grip.to(1);
    x.config = y.config = FOLLOW;
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const box = container.getBoundingClientRect();
    x.to(clamp(event.clientX - drag[0], -size() * 0.3, box.width - size() * 0.7));
    y.to(clamp(event.clientY - drag[1], -10, box.height - size()));
  });
  const release = () => {
    if (!drag) return;
    drag = null;
    grip.to(0);
    x.config = y.config = SETTLE;
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('keydown', (event) => {
    const move = {
      ArrowLeft: [-40, 0],
      ArrowRight: [40, 0],
      ArrowUp: [0, -40],
      ArrowDown: [0, 40],
    }[event.key];
    if (!move) return;
    event.preventDefault();
    untouched = false;
    x.to(clamp(x.target + move[0], -20, container.offsetWidth - size() + 20), 'morph');
    y.to(clamp(y.target + move[1], 0, container.offsetHeight - size()), 'morph');
  });
  onFrame(() => {
    element.style.transform = `translate(${x.x}px,${y.x}px)`;
  });
  drawLens('page', () => {
    const box = container.getBoundingClientRect();
    const base = size();
    const stretch = clamp((Math.abs(x.v) - Math.abs(y.v)) / 9000, -0.09, 0.09);
    const width = base * (1 + stretch + grip.x * 0.07);
    const height = base * (1 - stretch + grip.x * 0.07);
    const centerX = box.left + x.x + base / 2;
    const centerY = box.top + y.x + base / 2;
    return {
      s: [[centerX - width / 2, centerY - height / 2, width, height, 999]],
      tint: [1, 1, 1, 0.02],
      frost: 0,
      bz: base * 0.36,
      h: base * 0.27,
      base: base * 0.03,
      ch: 0.035,
      mag: 0.2,
      sh: scheme(0.13, 0.35),
      shB: 32,
      rim: scheme(0.35, 0.3),
      sat: 1,
    };
  });
};
