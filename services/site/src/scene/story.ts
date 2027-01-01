/*
 * What the scroll does to the part that says what Tupa is. The page lays the two phones, the house
 * and their words out as they stand at the end. This only moves them away from there, so the end is
 * right in every window, also without any of this.
 */
import { clamp, lerp, step } from './math';
import { type Box, Pour } from './pour';

/** Where there is room to tell it. The same as in style.css. */
export const STORY =
  '(prefers-reduced-motion: no-preference) and (min-height: 640px), (prefers-reduced-motion: no-preference) and (max-aspect-ratio: 1/1) and (min-height: 480px)';

/** When each thing happens, from the first moment of the scroll to the last. */
/** The words of a wide window rise, and the longer ones change places meanwhile. */
const RISE = [0.1, 0.24] as const;
const SWAP = [0.08, 0.16] as const;
/** The first phone makes room, and out of what it holds the house builds itself, still dark. */
const ASIDE = [0.14, 0.3] as const;
const TO_HOUSE = [0.17, 0.41] as const;
const HOUSE = [0.35, 0.41] as const;
/** The new plan flies into the room of Trip, which lights up, and then the others do. */
const FLIGHT = [0.4, 0.55] as const;
const LAMPS = [0.52, 0.65] as const;
/** What is there goes to its place beside the answer, or gives way to it. */
const SPREAD = [0.64, 0.74] as const;
/** The plan comes out where the assistant lives, and brings the second phone with it. */
const BACK = [0.655, 0.8] as const;
const TO_AI = [0.65, 0.815] as const;
const AI = [0.755, 0.815] as const;
/** The answer is large while people read it. */
const TOGETHER = [0.92, 0.97] as const;
/** The words that it covered. */
const LAST = [0.965, 1] as const;
/** The rooms of the suitcase and of the assistant, as parts of the picture of the house. */
const SUITCASE: Box = { x: 0.145, y: 0.61, w: 0.15, h: 0.17 };
const ASSISTANT: Box = { x: 0.66, y: 0.68, w: 0.15, h: 0.17 };
/** The order in which the rooms light up. The suitcase of Trip is the first. */
const ORDER = [1, 0, 3, 4, 2];
/** So many grains on a large screen, and on a phone. */
const GRAINS = [46_000, 32_000] as const;

const part = ([from, to]: readonly [number, number], x: number) => clamp((x - from) / (to - from));
const soft = (span: readonly [number, number], x: number) => step(span[0], span[1], x);

interface Things {
  section: HTMLElement;
  canvas: HTMLCanvasElement;
  /** The new plan, as it leaves the first phone. */
  card: HTMLElement;
  /** Someone adds a plan. */
  film: HTMLVideoElement;
  /** Two talks about it with an AI. */
  talks: HTMLElement;
  house: HTMLElement;
  /** Where the plan is on the first phone, as a part of its picture. */
  plan: Box;
}
interface Pose {
  x: number;
  y: number;
  scale: number;
}
const REST: Pose = { x: 0, y: 0, scale: 1 };

/** A film that plays by itself once it is on, and is over at once when the scroll goes past it. */
class Reel {
  private state: 'before' | 'on' | 'over' = 'before';
  private source = '';
  constructor(private readonly film: HTMLVideoElement) {
    film.addEventListener('ended', this.end);
    this.set('before');
  }
  /**
   * Loads it whole. Safari plays a film from an address only when the server hands out parts of it,
   * and Cloudflare does not do that for the files of a site.
   */
  async load(address: string) {
    try {
      const answer = await fetch(address);
      if (!answer.ok) throw new Error(`The film answers with ${answer.status}`);
      const source = URL.createObjectURL(await answer.blob());
      if (this.isGone) return URL.revokeObjectURL(source);
      this.film.src = this.source = source;
      if (this.state === 'on') this.play();
    } catch {
      // Then how it ends has to do.
      this.film.dataset.failed = '';
      if (this.state === 'on') this.set('over');
    }
  }
  private isGone = false;
  private play() {
    // A phone that saves its battery plays nothing, so how it ends has to do.
    this.film.play().then(
      () => this.state === 'before' && this.film.pause(),
      () => this.state === 'on' && this.set('over'),
    );
  }
  private readonly end = () => this.set('over');
  private set(state: 'before' | 'on' | 'over') {
    this.state = state;
    this.film.parentElement!.dataset.film = state;
  }
  show(when: 'before' | 'on' | 'over') {
    if (when === this.state || (when === 'on' && this.state === 'over')) return;
    if (when === 'on' && 'failed' in this.film.dataset) return this.set('over');
    this.set(when);
    if (when !== 'on') {
      this.film.pause();
      if (when === 'before' && this.film.readyState) this.film.currentTime = 0;
    } else if (this.source) this.play();
  }
  dispose() {
    this.isGone = true;
    this.film.removeEventListener('ended', this.end);
    this.film.pause();
    this.film.removeAttribute('src');
    if (this.source) URL.revokeObjectURL(this.source);
    delete this.film.parentElement!.dataset.film;
  }
}

/** The two talks as empty sheets, for the grains that build them. */
const sheets = (talks: HTMLElement) => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [talks.offsetWidth, talks.offsetHeight];
  const paint = canvas.getContext('2d')!;
  for (const sheet of talks.querySelectorAll<HTMLElement>('.talk')) {
    const { backgroundColor, borderRadius } = getComputedStyle(sheet);
    paint.fillStyle = backgroundColor;
    paint.beginPath();
    const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = sheet;
    paint.roundRect(x, y, w, h, parseFloat(borderRadius));
    paint.fill();
  }
  return canvas;
};

export class Story {
  private readonly stop = new AbortController();
  private readonly watcher: ResizeObserver;
  private readonly near: IntersectionObserver;
  private readonly reel: Reel;
  private readonly parts: HTMLElement[];
  private readonly words: HTMLElement[];
  private readonly pictures: HTMLImageElement[];
  private readonly lines: HTMLElement[];
  private paper: HTMLCanvasElement | undefined;
  private readonly heading: HTMLElement;
  private pour: Pour | undefined;
  private frame = 0;
  private last = 0;
  private at = -1;
  private boxes: Box[] = [];
  private list: Box = { x: 0, y: 0, w: 1, h: 1 };
  private says: Box = this.list;
  private titleBox: Box = this.list;
  private leadBox: Box = this.list;
  private cardBox: Box = this.list;
  /** How much room the words under the pictures take on a phone. */
  private slot = 0;
  /** A window that is taller than wide shows one thing after the other, as large as it can. */
  private isTall = false;
  private room = 0;
  private stage = 0;

  constructor(private readonly on: Things) {
    const { section, film, talks, house } = on;
    section.dataset.story = '';
    this.stageElement = section.firstElementChild as HTMLElement;
    this.reel = new Reel(film);
    this.parts = [film.parentElement!, house, talks];
    this.words = this.parts.map((one) => one.closest('li')!.lastElementChild as HTMLElement);
    this.pictures = [film.nextElementSibling as HTMLImageElement, ...house.querySelectorAll('img')];
    this.lines = [...talks.querySelectorAll<HTMLElement>('.asks, .says-it')];
    this.heading = this.stageElement.querySelector('.says')!;
    const { signal } = this.stop;
    addEventListener('scroll', this.wake, { passive: true, signal });
    this.watcher = new ResizeObserver(() => {
      this.measure();
      this.at = -1;
      // At once, because the next frame would show all of it at the end first.
      this.last = performance.now();
      cancelAnimationFrame(this.frame);
      this.tick(this.last);
    });
    this.watcher.observe(this.stageElement);
    // The graphics card gets to know the pictures before anyone sees them.
    this.near = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        this.near.disconnect();
        for (const picture of this.pictures) picture.loading = 'eager';
        void this.reel.load(film.dataset.src!);
        try {
          this.pour = new Pour(on.canvas, GRAINS[innerWidth < 700 ? 1 : 0]);
        } catch {
          // Without the grains things still come and go.
        }
        void Promise.all(this.pictures.map((picture) => picture.decode()))
          .then(() => {
            this.paper = sheets(talks);
            this.pour?.learn([...this.pictures, this.paper]);
            this.isReady = true;
            this.at = -1;
            this.wake();
          })
          .catch(() => {});
      },
      { rootMargin: '100% 0px' },
    );
    this.near.observe(section);
  }
  private readonly stageElement: HTMLElement;
  private isReady = false;

  private measure() {
    const stage = this.stageElement;
    // Without what this moved, because an offset knows nothing of a transform.
    const place = (element: HTMLElement): Box => {
      let [x, y] = [0, 0];
      for (
        let one: HTMLElement | null = element;
        one && one !== stage;
        one = one.offsetParent as HTMLElement | null
      ) {
        x += one.offsetLeft;
        y += one.offsetTop;
      }
      return { x, y, w: element.offsetWidth, h: element.offsetHeight };
    };
    this.boxes = this.parts.map(place);
    this.isTall = matchMedia('(max-aspect-ratio: 1/1)').matches;
    this.list = place(stage.querySelector('ul')!);
    this.says = place(this.heading);
    this.titleBox = place(this.heading.children[0] as HTMLElement);
    this.leadBox = place(this.heading.children[1] as HTMLElement);
    this.cardBox = place(this.on.card);
    this.slot = Math.max(...this.words.map((one) => one.offsetHeight)) + 14;
    this.stage = stage.offsetHeight;
    this.room = this.on.section.offsetHeight - this.stage;
  }
  private readonly wake = () => {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  };
  private readonly tick = (now: number) => {
    this.frame = 0;
    const { top } = this.on.section.getBoundingClientRect();
    // Not in sight, and it does not have to catch up when it comes back.
    if (top > this.stage || top < -this.room - this.stage) {
      this.reel.show(top > 0 ? 'before' : 'over');
      if (top > 0) this.show(0);
      return;
    }
    const wanted = clamp(-top / Math.max(1, this.room));
    const dt = clamp((now - this.last) / 1000, 0.001, 0.05);
    this.last = now;
    // A wheel moves in steps, so this follows it softly.
    const next = this.at < 0 ? wanted : lerp(this.at, wanted, 1 - Math.exp(-dt * 11));
    const isThere = Math.abs(next - wanted) < 0.0004;
    this.show(isThere ? wanted : next);
    this.reel.show(top > this.stage * 0.2 ? 'before' : this.at < ASIDE[0] + 0.03 ? 'on' : 'over');
    if (!isThere) this.frame = requestAnimationFrame(this.tick);
  };

  /** The first phone and the house stand in the middle until the answer needs its place. */
  private pair(at: number) {
    const [, house, answer] = this.boxes as [Box, Box, Box];
    const free = answer.x + answer.w - house.x - house.w;
    return this.isTall ? 0 : (free / 2) * (1 - soft(SPREAD, at));
  }
  private pose(i: number, at: number): Pose {
    const box = this.boxes[i]!;
    const { list, says, isTall } = this;
    const pair = this.pair(at);
    if (i === 1) return { x: pair, y: 0, scale: lerp(0.94, 1, soft([HOUSE[0], LAMPS[1]], at)) };
    // As large as the window allows: beside the words, or below them.
    const top = isTall ? list.y : says.y - 4;
    const height = list.y + list.h - top - (isTall || i ? this.slot : 0);
    const right = list.x + list.w;
    const room = isTall ? list.w : right - this.titleBox.x - this.titleBox.w - 48;
    const scale = Math.min(height / box.h, room / box.w);
    const half = (box.w * scale) / 2;
    const center = isTall
      ? list.x + list.w / 2
      : i
        ? Math.min(right - half, box.x + box.w / 2)
        : right - room / 2;
    const x = center - (box.x + box.w / 2);
    const y = top + (box.h * scale) / 2 - (box.y + box.h / 2);
    if (i === 2) {
      const away = 1 - soft(TOGETHER, at);
      return { x: x * away, y: y * away, scale: lerp(1, scale, away) };
    }
    // It gets smaller before it passes below the words.
    const large = 1 - soft([ASIDE[0], ASIDE[1] - (isTall ? 0 : 0.05)], at);
    // On a phone it stays below the house, in the middle, until there are two of them.
    const aside = isTall ? soft(TOGETHER, at) : soft([ASIDE[0] + 0.03, ASIDE[1]], at);
    return { x: lerp(x, pair, aside), y: y * large, scale: lerp(1, scale, large) };
  }
  /** On a wide window the words begin in the middle, beside the phone, and rise to their place. */
  private speak(at: number) {
    const [title, lead] = [...this.heading.children] as HTMLElement[];
    if (this.isTall) return;
    const { says, list, titleBox, leadBox } = this;
    const away = 1 - soft(RISE, at);
    const all = titleBox.h + 26 + leadBox.h;
    const top = says.y + (list.y + list.h - says.y - all) / 2;
    title!.style.transform = `translateY(${(top - titleBox.y) * away}px)`;
    const isDown = at < SWAP[1];
    lead!.style.transform = isDown
      ? `translate(${titleBox.x - leadBox.x}px, ${top + titleBox.h + 26 - leadBox.y - (1 - away) * 40}px)`
      : '';
    lead!.style.opacity = String(
      isDown
        ? 1 - soft([SWAP[0], SWAP[1] - 0.02], at)
        : // The large answer needs this place for a while.
          soft([0.35, 0.41], at) * (1 - soft([0.66, 0.71], at) * (1 - soft(LAST, at))),
    );
  }
  private boxAt(i: number, { x, y, scale }: Pose): Box {
    const box = this.boxes[i]!;
    const [w, h] = [box.w * scale, box.h * scale];
    return { x: box.x + x + (box.w - w) / 2, y: box.y + y + (box.h - h) / 2, w, h };
  }
  /** The screen of a phone, without its frame. */
  private inside(i: number, pose: Pose): Box {
    const { x, y, w, h } = this.boxAt(i, pose);
    const rim = 7 * pose.scale;
    return { x: x + rim, y: y + rim, w: w - 2 * rim, h: h - 2 * rim };
  }
  private show(at: number) {
    if (at === this.at || !this.boxes.length) return;
    this.at = at;
    const { card, house, plan } = this.on;
    const { isTall } = this;
    const poses = this.parts.map((_, i) => this.pose(i, at));
    // On a phone what lies behind the large answer steps back until all of them stand together.
    const gone = (from: number, to: number) =>
      isTall ? 1 - soft([from, to], at) * (1 - soft(LAST, at)) : 1;
    const seen = [gone(0.655, 0.7), soft(HOUSE, at) * gone(0.7, 0.765), soft(AI, at)];
    this.parts.forEach((element, i) => {
      const { x, y, scale } = poses[i]!;
      element.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      element.style.opacity = String(seen[i]);
    });
    const says = isTall
      ? // They take turns in one place.
        [
          1 - soft([0.4, 0.45], at),
          soft([0.45, 0.5], at) * (1 - soft([0.665, 0.705], at)),
          soft([0.71, 0.75], at),
        ]
      : [soft([0.25, 0.32], at), soft([0.4, 0.46], at), soft([0.74, 0.79], at)];
    this.speak(at);
    this.words.forEach((element, i) => {
      element.style.opacity = String(says[i]);
      if (i < 2) element.style.transform = `translateX(${this.pair(at)}px)`;
    });
    // Someone asks, and then it answers, once after the other.
    this.lines.forEach((line, i) => {
      const from = AI[1] - 0.025 + i * 0.024;
      const shown = soft([from, from + 0.02], at);
      line.style.opacity = String(shown);
      line.style.translate = `0 ${(1 - shown) * 0.6}em`;
    });
    ORDER.forEach((room, i) => {
      const from = i ? lerp(LAMPS[0] + 0.035, LAMPS[1] - 0.03, i / (ORDER.length - 1)) : LAMPS[0];
      house.style.setProperty(`--lamp-${room}`, String(soft([from, from + 0.03], at)));
    });
    house.style.setProperty('--lamps', String(soft([LAMPS[1] - 0.05, LAMPS[1]], at)));
    house.style.pointerEvents = at > LAMPS[1] ? '' : 'none';

    const phone = this.inside(0, poses[0]!);
    const home = this.boxAt(1, poses[1]!);
    const answer = this.boxAt(2, poses[2]!);
    const roomOf = ({ x, y, w, h }: Box): Box => ({
      ...{ x: home.x + x * home.w, y: home.y + y * home.h },
      ...{ w: w * home.w, h: h * home.h },
    });
    this.fly(at, phone, roomOf(SUITCASE), roomOf(ASSISTANT), answer);

    if (!this.pour || !this.isReady) return;
    // The grains may fly beyond the column, so their canvas is as wide as the window.
    const beside = (this.on.canvas.clientWidth - this.stageElement.offsetWidth) / 2;
    const wide = (box: Box): Box => ({ ...box, x: box.x + beside });
    const [added, dark, lit] = this.pictures;
    const all = { x: 0, y: 0, w: 1, h: 1 };
    const [building, answering] = [part(TO_HOUSE, at), part(TO_AI, at)];
    const { canvas } = this.on;
    // They are gone before anything moves again in what they built.
    if (building > 0 && at < HOUSE[1]) {
      // No grain crosses the words.
      canvas.style.clipPath = `inset(${this.isTall ? 0 : this.list.y - 12}px 0 0)`;
      canvas.style.opacity = String(1 - soft([HOUSE[0] + 0.03, HOUSE[1]], at));
      const [from, to] = [wide(phone), wide(home)];
      this.pour.draw(building, from, { of: added!, ...all }, to, { of: dark!, ...all }, 0.03);
    } else if (answering > 0 && at < AI[1]) {
      canvas.style.clipPath = '';
      canvas.style.opacity = String(1 - soft([AI[0] + 0.03, AI[1]], at));
      const [from, to] = [wide(roomOf(ASSISTANT)), wide(answer)];
      const first = { of: lit!, ...ASSISTANT };
      this.pour.draw(answering, from, first, to, { of: this.paper!, ...all }, 0.05);
    } else this.pour.clear();
  }
  /** The new plan leaves the phone, goes to its room, and comes back with the assistant. */
  private fly(at: number, phone: Box, room: Box, door: Box, answer: Box) {
    const { card, plan } = this.on;
    const { list, cardBox } = this;
    const middle = ({ x, y, w, h }: Box) => ({ x: x + w / 2, y: y + h / 2, w });
    const isBack = at > (FLIGHT[1] + BACK[0]) / 2;
    const t = part(isBack ? BACK : FLIGHT, at);
    // In the air it is large enough to be read.
    const large = clamp(phone.w, 210, list.w * 0.62);
    const row = middle({
      ...{ x: phone.x + plan.x * phone.w, y: phone.y + plan.y * phone.h },
      ...{ w: plan.w * phone.w, h: plan.h * phone.h },
    });
    const [from, to] = isBack
      ? [middle(door), { ...middle(answer), w: answer.w * 0.6 }]
      : [row, middle(room)];
    // It rises first, so people see what leaves.
    const away = step(isBack ? 0 : 0.24, 1, t);
    const size =
      t < 0.6
        ? lerp(isBack ? from.w * 0.5 : from.w, large, step(0, isBack ? 0.5 : 0.28, t))
        : lerp(large, isBack ? to.w : to.w * 0.95, step(0.6, 1, t));
    const w = size;
    const scale = w / cardBox.w;
    const h = cardBox.h * scale;
    const x = lerp(from.x, to.x, away) - w / 2;
    const y = lerp(from.y, to.y, away) - Math.sin(Math.PI * away) * list.h * 0.12 - h / 2;
    const shown = t <= 0 || t >= 1 ? 0 : step(0, 0.12, t) * (1 - step(0.92, 1, t));
    card.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    card.style.opacity = String(shown);
  }
  dispose() {
    this.stop.abort();
    this.watcher.disconnect();
    this.near.disconnect();
    cancelAnimationFrame(this.frame);
    this.pour?.clear();
    this.reel.dispose();
    delete this.on.section.dataset.story;
    for (const element of [
      ...this.parts,
      ...this.words,
      ...this.heading.children,
      ...this.lines,
      this.on.card,
    ])
      element.removeAttribute('style');
  }
}
