import { colors, grow, materials } from '../materials.js';
import { calm, clamp, Spring } from '../motion.js';
import { draw, isVisible, layerOf, now, onFrame, shapeOf } from '../stage.js';

const THUMB_INSET = 25;

/** A slider filled with liquid that settles after a fast drag. Wraps a native range input. */
export const mountSlider = (element, { format = String, onChange } = {}) => {
  const input = element.querySelector('input');
  const tube = element.querySelector('.t-tube');
  const thumb = element.querySelector('.t-thumb');
  const fraction = () => (input.value - input.min) / (input.max - input.min);
  const position = new Spring(fraction(), 'drag');
  const wave = new Spring(0, 'slosh');
  const grip = new Spring(0, 'lift');
  let lastSpeed = 0;
  const thumbX = () => THUMB_INSET + position.x * (tube.offsetWidth - 2 * THUMB_INSET);
  const update = () => {
    position.to(fraction());
    input.setAttribute('aria-valuetext', format(+input.value));
    onChange?.(+input.value);
  };
  input.addEventListener('input', update);
  input.addEventListener('pointerdown', () => grip.to(1));
  input.addEventListener('pointerup', () => grip.to(0));
  input.addEventListener('pointercancel', () => grip.to(0));
  onFrame(() => {
    const speed = position.v * tube.offsetWidth;
    if (!calm) {
      wave.v += clamp((speed - lastSpeed) * 0.55, -900, 900);
      wave.x = clamp(wave.x, -20, 20);
      lastSpeed = speed;
    }
    tube.style.setProperty('--f', `${thumbX() + 15}px`);
    thumb.style.transform =
      `translateX(${thumbX() - 1}px) scaleY(${1 + grip.x * 0.35}) ` +
      `rotate(${clamp(wave.x * -0.5, -9, 9)}deg)`;
  });
  draw(layerOf(element), () => {
    const shape = shapeOf(tube);
    if (!isVisible(shape)) return null;
    return {
      ...materials.track(),
      s: [grow(shape, grip.x * 1.5)],
      lq: { x: shape[0] + thumbX() + 15, s: wave.x, p: now() * 4, c: colors.ink() },
    };
  });
  update();
};

/** A progress bar with the same liquid. */
export const mountProgress = (element, { value = 0 } = {}) => {
  const level = new Spring(value, 'morph');
  const announce = (next) => element.setAttribute('aria-valuenow', Math.round(next * 100));
  onFrame(() => element.style.setProperty('--f', `${level.x * 100}%`));
  draw(layerOf(element), () => {
    const shape = shapeOf(element);
    if (!isVisible(shape)) return null;
    const edge = shape[0] + level.x * (shape[2] + 4);
    const tilt = clamp(level.v * 5, -9, 9);
    return {
      ...materials.track(),
      s: [shape],
      lq: { x: edge, s: tilt, p: now() * 4, c: colors.ink() },
    };
  });
  announce(value);
  return {
    reset() {
      level.set(0);
      announce(0);
    },
    set(next) {
      level.to(next);
      announce(next);
    },
  };
};
