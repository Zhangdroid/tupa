/** A part of a picture that moves, as frames side by side on one sheet. */
export interface Strip {
  src: string;
  /** Where the part lies in the whole picture: left, top, width and height. */
  at: readonly number[];
  columns: number;
  count: number;
}

/** Shows any moment between two frames of a strip. */
export class Film {
  private frames: (ImageBitmap | null)[] = [];
  private sheet: HTMLImageElement | undefined;
  readonly last: number;

  constructor(private readonly strip: Strip) {
    this.last = strip.count - 1;
  }

  /** Unpacks every frame before the first move, so that nothing has to wait while it runs. */
  async load() {
    const { src, at, columns, count } = this.strip;
    const [, , w = 0, h = 0] = at;
    const sheet = Object.assign(new Image(), { src });
    await sheet.decode();
    this.sheet = sheet;
    this.frames = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        createImageBitmap(sheet, (i % columns) * w, Math.floor(i / columns) * h, w, h).catch(
          () => null,
        ),
      ),
    );
  }

  draw(c: CanvasRenderingContext2D, moment: number) {
    if (!this.sheet) return;
    const [x = 0, y = 0, w = 0, h = 0] = this.strip.at;
    const first = Math.min(this.last, Math.max(0, Math.floor(moment)));
    const part = Math.min(1, Math.max(0, moment - first));
    c.clearRect(x, y, w, h);
    /* Adding both parts keeps soft shadows exactly between the two. */
    c.globalCompositeOperation = 'lighter';
    for (const [i, share] of [
      [first, 1 - part],
      [first + 1, part],
    ] as const) {
      if (share < 0.004 || i > this.last) continue;
      c.globalAlpha = share;
      const frame = this.frames[i];
      const { columns } = this.strip;
      if (frame) c.drawImage(frame, x, y);
      else
        c.drawImage(this.sheet, (i % columns) * w, Math.floor(i / columns) * h, w, h, x, y, w, h);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  dispose() {
    for (const frame of this.frames) frame?.close();
    this.frames = [];
  }
}

/** Calls back once when an element comes near the screen, and once when it can really be seen. */
export const onArrival = (element: Element, near: () => void, seen: () => void) => {
  const watch = (run: () => void, options: IntersectionObserverInit) => {
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watcher.disconnect();
      run();
    }, options);
    watcher.observe(element);
    return watcher;
  };
  const watchers = [watch(near, { rootMargin: '900px' }), watch(seen, { threshold: 0.55 })];
  return () => {
    for (const watcher of watchers) watcher.disconnect();
  };
};
