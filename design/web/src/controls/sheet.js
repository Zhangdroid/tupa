import { materials, scheme } from '../materials.js';
import { clamp, Spring } from '../motion.js';
import { addSheet, onFrame, shapeOf } from '../stage.js';

/** A bottom sheet on a native modal dialog. Drag the grabber down to close it. */
export const mountSheet = (dialog) => {
  const surface = dialog.querySelector('.t-sheet');
  const grabber = dialog.querySelector('.t-grabber');
  const progress = new Spring(0, 'morph');
  const offset = new Spring(0, 'drag');
  const close = () => {
    progress.to(0);
    offset.to(0);
  };
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.querySelector('.t-scrim').addEventListener('click', close);
  for (const button of dialog.querySelectorAll('[data-close]')) {
    button.addEventListener('click', close);
  }
  onFrame(() => {
    if (!dialog.open) return;
    const hidden = (1 - progress.x) * (surface.offsetHeight + 30);
    surface.style.transform = `translateY(${hidden + offset.x}px)`;
    if (!progress.target && progress.x < 0.015) dialog.close();
  });

  let drag = null;
  grabber.addEventListener('pointerdown', (event) => {
    drag = { start: event.clientY, y: event.clientY, time: event.timeStamp, speed: 0 };
    grabber.setPointerCapture(event.pointerId);
  });
  grabber.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const distance = event.clientY - drag.start;
    const elapsed = Math.max(1, event.timeStamp - drag.time);
    drag.speed = 0.6 * drag.speed + (0.4 * (event.clientY - drag.y)) / elapsed;
    drag.y = event.clientY;
    drag.time = event.timeStamp;
    offset.to(distance > 0 ? distance : -((-distance) ** 0.7));
  });
  const release = (event) => {
    if (!drag) return;
    const { start, speed } = drag;
    drag = null;
    if (event.clientY - start > surface.offsetHeight * 0.35 || speed > 0.5) close();
    else offset.to(0);
  };
  grabber.addEventListener('pointerup', release);
  grabber.addEventListener('pointercancel', release);

  addSheet({
    element: dialog,
    scrim: () => clamp(progress.x) * 0.42,
    glass: () => ({
      ...materials.bar(),
      frost: 2.6,
      tint: scheme([0.95, 0.955, 0.95, 0.84], [0.13, 0.14, 0.15, 0.82]),
      s: [shapeOf(surface)],
      bz: 18,
      h: 14,
    }),
  });
  return {
    open() {
      dialog.showModal();
      offset.set(0);
      progress.to(1);
    },
    close,
  };
};
