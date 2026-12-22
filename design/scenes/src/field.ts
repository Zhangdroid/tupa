export const COLUMNS = 80;
export const ROWS = 56;

/**
 * A coarse grid of springs over the canvas. The pointer pushes the cells near it, and every grain
 * follows the cell it is in. The cost does not grow with the length of the pointer's path.
 */
export class Field {
  /** The shift of every cell in CSS pixels, as x and y. */
  readonly shift = new Float32Array(COLUMNS * ROWS * 2);
  private readonly speed = new Float32Array(COLUMNS * ROWS * 2);
  private pointer: { x: number; y: number } | undefined;
  private travel = { x: 0, y: 0 };
  private burst = 0;
  /** About the largest shift. */
  reach = 1;
  /** False once every cell is back in its place. */
  busy = false;

  move(x: number, y: number, pressed = false) {
    if (this.pointer) {
      this.travel.x += x - this.pointer.x;
      this.travel.y += y - this.pointer.y;
    }
    this.pointer = { x, y };
    if (pressed) this.burst = 1;
    this.busy = true;
  }

  /** Cells are on their way back, and no pointer holds them. */
  get returning() {
    return this.busy && !this.pointer;
  }

  leave() {
    this.pointer = undefined;
    this.travel = { x: 0, y: 0 };
  }

  step(dt: number, width: number, height: number, radius: number) {
    if (!this.busy || !width || !height) return;
    const { shift, speed, pointer, travel } = this;
    const reach = (this.reach = radius * 0.3);
    const [cellX, cellY] = [width / COLUMNS, height / ROWS];
    // Small steps keep the springs steady when a frame is late.
    const steps = Math.ceil(dt / 0.017);
    const h = dt / steps;
    const damping = Math.exp(-7 * h);
    // The grains are swept along a little, but a fast pointer does not tear the picture.
    const pace = Math.hypot(travel.x, travel.y);
    const sweep = pace ? (Math.min(pace, radius) / pace) * 1.6 : 0;
    const rest = pointer ? 0.55 + this.burst * 1.4 : 0;
    let largest = 0;
    for (let row = 0, i = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++, i += 2) {
        let [toX, toY] = [0, 0];
        if (pointer) {
          const dx = (column + 0.5) * cellX - pointer.x;
          const dy = (row + 0.5) * cellY - pointer.y;
          const near = (dx * dx + dy * dy) / (radius * radius);
          if (near < 5) {
            const force = Math.exp(-near * 1.3);
            const away = (rest * reach * force) / (Math.sqrt(dx * dx + dy * dy) + 4);
            [toX, toY] = [dx * away, dy * away];
            speed[i]! += travel.x * sweep * force;
            speed[i + 1]! += travel.y * sweep * force;
          }
        }
        for (let n = 0; n < steps; n++) {
          speed[i] = (speed[i]! + (toX - shift[i]!) * 46 * h) * damping;
          speed[i + 1] = (speed[i + 1]! + (toY - shift[i + 1]!) * 46 * h) * damping;
          shift[i]! += speed[i]! * h;
          shift[i + 1]! += speed[i + 1]! * h;
        }
        largest = Math.max(largest, Math.abs(shift[i]!), Math.abs(shift[i + 1]!));
      }
    }
    this.travel = { x: 0, y: 0 };
    this.burst *= Math.exp(-dt * 9);
    if (!pointer && largest < 0.2) {
      shift.fill(0);
      speed.fill(0);
      this.busy = false;
    }
  }
}
