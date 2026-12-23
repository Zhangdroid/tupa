/* The rooms of the house in house.ts: how bright each is, and which one is at a place of the picture. */

/** Lamps that get brighter or darker, each on its way to `to`. As in the picture, all of them are at 1. */
export class Lamps {
  readonly now = new Float32Array(5).fill(1);
  private to = [1, 1, 1, 1, 1];
  /** Lights one room and dims the others. Without one, all are as before. */
  light(room: number) {
    this.to = this.to.map((_, i) => (room < 0 ? 1 : room === i ? 1 : 0.12));
  }
  /** Is there at once, while nobody sees it. */
  jump() {
    this.now.set(this.to);
  }
  get isHome() {
    return this.now.every((value) => value === 1);
  }
  /** Goes on by `dt` seconds. Returns whether something changed. */
  step(dt: number) {
    let moves = false;
    this.to.forEach((to, i) => {
      const rest = to - this.now[i]!;
      if (!rest) return;
      moves = true;
      this.now[i] = Math.abs(rest) < 0.01 ? to : this.now[i]! + rest * (1 - Math.exp(-dt * 9));
    });
    return moves;
  }
}

/** Where the rooms open in the front wall: the middle of the floor. The same as `room` in house.ts. */
const ROOMS = [
  [0, -0.88],
  [-0.98, -0.88],
  [0.98, -0.88],
  [-0.5, 0.105],
  [0.5, 0.105],
] as const;
const FRONT = 0.56;
const RADIUS = 0.335;
const SPRING = 0.4;

/** From the side its corners come nearer, so it steps back for them and stays inside its picture. */
export const zoomOf = ({ turn, zoom }: Pick<Stand, 'turn' | 'zoom'>) =>
  zoom * (1 - 0.17 * Math.max(0, Math.sin(turn) ** 2 - 0.06));

export interface Stand {
  turn: number;
  up: number;
  zoom: number;
  aspect: number;
}
const spin = (a: number, b: number, angle: number) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [c * a + s * b, -s * a + c * b] as const;
};
/** Half the width and half the height that the eye sees at a distance of one. */
const lens = (stand: Stand) => 3.5 * zoomOf(stand) * Math.min(1, stand.aspect);

/** The room at a place of the picture, from 0 to 1 across and down. */
export const roomAt = (x: number, y: number, stand: Stand) => {
  const k = lens(stand);
  let [ox, oy, oz] = [0, 0, 5.4];
  let [dx, dy, dz] = [((x * 2 - 1) * stand.aspect) / k, (1 - y * 2) / k, -1];
  [oy, oz] = spin(oy, oz, stand.up);
  [dy, dz] = spin(dy, dz, stand.up);
  [ox, oz] = spin(ox, oz, -stand.turn);
  [dx, dz] = spin(dx, dz, -stand.turn);
  oy += 0.03;
  // From behind nobody sees a room.
  if (oz < FRONT) return -1;
  const t = (FRONT - oz) / dz;
  if (t <= 0) return -1;
  const [px, py] = [ox + dx * t, oy + dy * t];
  return ROOMS.findIndex(([cx, cy]) => {
    const [u, v] = [Math.abs(px - cx), py - cy];
    const edge = RADIUS + 0.07;
    return v > -0.08 && (v < SPRING ? u < edge : Math.hypot(u, v - SPRING) < edge);
  });
};

/** Where the ground in front of a room is in the picture, from 0 to 1 across and down. */
export const doorstep = (room: number, stand: Stand) => {
  const k = lens(stand);
  const [cx, cy] = ROOMS[room]!;
  let x: number = cx;
  let y = cy - 0.06;
  let z = FRONT;
  [x, z] = spin(x, z, stand.turn);
  [y, z] = spin(y, z, -stand.up);
  const far = 5.4 - z;
  return [((x / far) * k) / stand.aspect / 2 + 0.5, 0.5 - ((y / far) * k) / 2] as const;
};
