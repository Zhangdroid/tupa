/** How far the light reaches, in pixels: how near the mouse has to come. */
const REACH = 320;
const FURTHEST = 38;

/** The angle in degrees and the strength of the light, for a mouse at this distance from the door. */
export const leanFor = (x: number, y: number) => {
  const near = Math.max(0, 1 - Math.hypot(x, y) / REACH);
  // Soft at the edge of its reach, so the light never jumps towards the mouse.
  const pull = near * near * (3 - 2 * near);
  const towards = Math.atan2(x, Math.max(y, 0) + 130) * (180 / Math.PI);
  return { angle: Math.max(-FURTHEST, Math.min(FURTHEST, towards)) * Math.min(1, pull * 2), pull };
};

/** Lets the light of a `Ground` lean towards the mouse. Works only while the mouse is near. */
export const leanTo = (light: HTMLElement) => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const controller = new AbortController();
  const { signal } = controller;
  let target = { angle: 0, pull: 0 };
  let angle = 0;
  let pull = 0;
  let last = 0;
  let request = 0;
  const frame = (now: number) => {
    const share = 1 - Math.exp(-Math.min(0.05, (now - last) / 1000) * 7);
    last = now;
    angle += (target.angle - angle) * share;
    pull += (target.pull - pull) * share;
    const resting = Math.abs(target.angle - angle) < 0.05 && Math.abs(target.pull - pull) < 0.005;
    if (resting) ({ angle, pull } = target);
    // The top edge stays at the door, and only the far end moves.
    light.style.transform = angle ? `skewX(${angle.toFixed(2)}deg)` : '';
    light.style.opacity = pull ? (0.78 + 0.22 * pull).toFixed(3) : '';
    request = resting ? 0 : requestAnimationFrame(frame);
  };
  const aim = (next: typeof target) => {
    if (next.angle === target.angle && next.pull === target.pull) return;
    target = next;
    if (request) return;
    last = performance.now();
    request = requestAnimationFrame(frame);
  };
  addEventListener(
    'pointermove',
    ({ clientX, clientY, pointerType }) => {
      if (pointerType !== 'mouse' || calm.matches) return;
      // The line does not move with the light, so its place gives the door.
      const line = light.parentElement!.getBoundingClientRect();
      const door = line.left + light.offsetLeft;
      aim(leanFor(clientX - door, clientY - line.top));
    },
    { passive: true, signal },
  );
  document.documentElement.addEventListener('pointerleave', () => aim({ angle: 0, pull: 0 }), {
    signal,
  });
  return () => {
    controller.abort();
    cancelAnimationFrame(request);
  };
};
