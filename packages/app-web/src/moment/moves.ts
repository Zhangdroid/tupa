/** How an emoji moves. It says what the thing does: a hand waves, rain falls, a plane is in the air. */
export type Move = 'wave' | 'spin' | 'drift' | 'rain' | 'snow' | 'glint' | 'hop' | 'shake';

/** Angle in degrees, shift in parts of the font size, and extra light. */
export interface Pose {
  angle?: number;
  x?: number;
  y?: number;
  light?: number;
}

const turn = 2 * Math.PI;
/** Swells and settles, slowest at both ends. */
const swell = (part: number) => Math.sin(Math.PI * part) ** 2;

/**
 * Milliseconds, the wait before, and where the emoji is after a part of that time. Every way is one
 * smooth curve that starts and ends at rest where it began, so nothing jerks or jumps back.
 * `Moment.swift` has the same.
 */
export const moves: Record<Move, { time: number; wait: number; at: (part: number) => Pose }> = {
  wave: {
    time: 1900,
    wait: 500,
    at: (p) => ({ angle: 18 * swell(p) * Math.sin(turn * 3 * p) }),
  },
  // One whole turn. After half of one, the light on the sun would jump.
  spin: { time: 7000, wait: 400, at: (p) => ({ angle: 360 * p ** 3 * (p * (6 * p - 15) + 10) }) },
  drift: { time: 5200, wait: 300, at: (p) => ({ x: 0.16 * swell(p) * Math.sin(turn * p) }) },
  rain: { time: 5200, wait: 300, at: (p) => ({ x: 0.1 * swell(p) * Math.sin(turn * p) }) },
  snow: {
    time: 5600,
    wait: 300,
    at: (p) => ({ angle: 26 * swell(p) * Math.sin(turn * p), y: 0.1 * swell(p) }),
  },
  glint: {
    time: 3600,
    wait: 400,
    at: (p) => ({ angle: -8 * swell(p), light: 0.4 * Math.sin(turn * p) ** 2 }),
  },
  // Its nose goes up as it climbs and down as it sinks.
  hop: {
    time: 4600,
    wait: 500,
    at: (p) => ({
      x: 0.12 * swell(p),
      y: -0.2 * swell(p),
      angle: -7 * swell(p) * Math.sin(turn * p),
    }),
  },
  shake: {
    time: 1500,
    wait: 600,
    at: (p) => ({ angle: 7 * swell(p) * Math.sin(turn * 4 * p) }),
  },
};

const steps = 60;
/** The same as keyframes for the browser, close enough to each other to be one curve. */
export const keyframes = (move: Move): Keyframe[] =>
  Array.from({ length: steps + 1 }, (_, index) => {
    const { angle = 0, x = 0, y = 0, light } = moves[move].at(index / steps);
    return {
      transform: `translate(${x.toFixed(4)}em, ${y.toFixed(4)}em) rotate(${angle.toFixed(3)}deg)`,
      ...(light === undefined ? {} : { filter: `brightness(${(1 + light).toFixed(3)})` }),
    };
  });
