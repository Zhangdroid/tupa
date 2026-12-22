import FilmWorker from './film.worker?worker&inline';

/** A part of a picture that moves, as frames side by side on one sheet. */
export interface Strip {
  src: string;
  /** Where the part lies in the whole picture: left, top, width and height. */
  at: readonly number[];
  columns: number;
  count: number;
}

let worker: Worker | undefined;
let refused = false;
let asked = 0;
const waiting = new Map<number, { done: (frames: ImageBitmap[]) => void; fail: () => void }>();
const start = () => {
  const own = new FilmWorker();
  own.onmessage = ({ data }: MessageEvent<{ id: number; frames?: ImageBitmap[] }>) => {
    const film = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.frames) film?.done(data.frames);
    else film?.fail();
  };
  own.onerror = () => {
    refused = true;
    for (const { fail } of waiting.values()) fail();
    waiting.clear();
  };
  return own;
};
const unpackAway = async ({ src, at, columns, count }: Strip) => {
  const sheet = await (await fetch(src)).blob();
  if (refused) throw new Error('This page may not start a worker');
  worker ??= start();
  const id = asked++;
  return new Promise<ImageBitmap[]>((done, fail) => {
    waiting.set(id, { done, fail });
    worker!.postMessage({ id, sheet, at, columns, count });
  });
};
/** For pages that may not start a worker. One frame at a time, so the page can move in between. */
const unpackHere = async ({ src, at, columns, count }: Strip) => {
  const [, , w = 0, h = 0] = at;
  const sheet = Object.assign(new Image(), { src });
  await sheet.decode();
  const frames: ImageBitmap[] = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = [(i % columns) * w, Math.floor(i / columns) * h];
    frames.push(await createImageBitmap(sheet, x, y, w, h));
    await new Promise((next) => setTimeout(next));
  }
  return frames;
};
const unpack = (strip: Strip) => unpackAway(strip).catch(() => unpackHere(strip));

/** Shows any moment between two frames of a strip. */
export class Film {
  private frames: ImageBitmap[] = [];
  readonly last: number;

  constructor(private readonly strip: Strip) {
    this.last = strip.count - 1;
  }

  /** Unpacks every frame away from the page, which would stop for each of them otherwise. */
  async load() {
    this.frames = await unpack(this.strip);
  }

  draw(c: CanvasRenderingContext2D, moment: number) {
    if (!this.frames.length) return;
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
      c.drawImage(this.frames[i]!, x, y);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  dispose() {
    for (const frame of this.frames) frame.close();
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
