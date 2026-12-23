/** A frame that takes the graphics chip longer than this misses its slot on most screens. */
const SLOT = 18;

/**
 * Tells whether the graphics chip falls behind. The time between two frames cannot tell: a computer
 * that saves its battery shows only 30 frames a second, however little there is to draw, and a
 * coarser picture would not help it.
 */
export class Strain {
  /** Whether the last frame that was measured took too long. */
  behind = false;
  private measuring = false;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Call it at the end of a frame. */
  measure() {
    const { gl } = this;
    if (this.measuring || gl.isContextLost()) return;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return;
    gl.flush();
    this.measuring = true;
    setTimeout(() => {
      this.measuring = false;
      this.behind =
        !gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED;
      gl.deleteSync(sync);
    }, SLOT);
  }
}
