/** Whether a mouse button or a finger is down at this moment. */
let isDown = false;
if (typeof window !== 'undefined') {
  addEventListener('pointerdown', () => (isDown = true), { capture: true });
  for (const end of ['pointerup', 'pointercancel'])
    addEventListener(end, () => (isDown = false), { capture: true });
}

/**
 * Runs at once, or right after the press that is on its way. Leaving a field often changes how high
 * it is. If that happened between press and release, the button below would move away from the
 * pointer, and the press would do nothing.
 */
export function afterPress(run: () => void) {
  if (!isDown) return run();
  const controller = new AbortController();
  const { signal } = controller;
  const end = () => {
    controller.abort();
    // The click comes right behind.
    setTimeout(run);
  };
  addEventListener('pointerup', end, { signal });
  addEventListener('pointercancel', end, { signal });
}
