import { measure, type Measure } from '@tupa/app-web/reading';
import { calm } from '@tupa/controls';
import type { Ebook } from '../../core/ebook';
import { foldAt, polygon, shadeFrom, type Point } from './fold';
import type { ReaderSettings, Turning } from './settings';
import { loadPictures, sectionAt, type Piece, type Shown, type View, type ViewProps } from './view';

const gap = 64;
/** From here on two pages fit beside each other. */
export const wide = 820;

const part = (root: HTMLElement, name: string, element = 'div') => {
  const made = document.createElement(element);
  made.className = name;
  root.append(made);
  return made;
};

/** One sheet of paper with a page on it. Two of them are enough to turn through any book. */
class Leaf {
  readonly root: HTMLElement;
  readonly frame: HTMLElement;
  readonly flow: HTMLElement;
  private readonly head: HTMLElement;
  private readonly left: HTMLElement;
  private readonly right: HTMLElement;
  map: Measure | undefined;
  section = -1;
  page = 0;
  count = 1;
  private step = 1;
  private laid = '';

  constructor(
    host: HTMLElement,
    private readonly ebook: Ebook,
    /** The pictures have come, so every line stands elsewhere. */
    private readonly onPictures: (leaf: Leaf) => void,
  ) {
    this.root = part(host, 'bk-leaf');
    this.head = part(this.root, 'bk-head', 'p');
    this.frame = part(this.root, 'bk-frame');
    this.flow = part(this.frame, 'bk-flow');
    // The other pages go on beside this one.
    this.flow.dataset.mayCut = '';
    const foot = part(this.root, 'bk-foot', 'p');
    this.left = part(foot, '', 'span');
    this.right = part(foot, '', 'span');
  }

  get own() {
    return this.ebook.sections[this.section]!;
  }

  load(section: number) {
    if (section === this.section) return;
    this.section = section;
    this.laid = '';
    this.flow.replaceChildren(...this.own.make().childNodes);
    loadPictures(this.flow, this.ebook, () => {
      if (this.section !== section) return;
      this.laid = '';
      this.onPictures(this);
    });
  }

  /** Lays the text out for this size of the window. `key` says what that depends on. */
  lay(key: string, spread: boolean) {
    if (key === this.laid) return;
    this.laid = key;
    const { clientWidth } = this.frame;
    const columns = spread && clientWidth >= wide - 80 ? 2 : 1;
    this.step = clientWidth + gap;
    this.flow.style.columnGap = `${gap}px`;
    this.flow.style.columnCount = String(columns);
    this.map = measure(this.flow);
    const column = (clientWidth - (columns - 1) * gap) / columns + gap;
    const all = Math.max(1, Math.round((this.flow.scrollWidth + gap) / column));
    this.count = Math.ceil(all / columns);
  }

  pageOf(letter: number) {
    const left = this.map!.placeOf(letter) ?? 0;
    return Math.max(0, Math.min(this.count - 1, Math.floor((left + 2) / this.step)));
  }

  show(page: number) {
    this.page = page;
    this.flow.style.transform = `translateX(${-page * this.step}px)`;
  }

  shown(): Shown {
    const { page, count, section } = this;
    const { start, letters } = this.own;
    const isEnd = page >= count - 1;
    return {
      ...{ page, count, section },
      place: start + (page ? this.map!.letterAt(page * this.step) : 0),
      until: start + (isEnd ? letters : this.map!.letterAt((page + 1) * this.step)),
      isFirst: section === 0 && page === 0,
      isLast: isEnd && section === this.ebook.sections.length - 1,
    };
  }

  write({ head, left, right }: { head: string; left: string; right: string }) {
    this.head.textContent = head;
    this.left.textContent = left;
    this.right.textContent = right;
  }
}

const shade = (strength: number) => `rgb(0 0 0 / ${strength.toFixed(3)})`; // design: the shadow of paper
/** Fast at first, and it comes to rest like a page that falls. */
const ease = (t: number) => 1 - (1 - t) ** 3;
/** The way of a page that is turned without a finger: it lifts, then it falls. */
const roll = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

interface Move {
  by: 1 | -1;
  /** The one that moves over the other, and is gone at 1. */
  over: Leaf;
  under: Leaf;
  /** From 0, where `over` lies flat, to 1. */
  at: number;
  /** How far the corner stands from its edge of the page. */
  lift: number;
  top: boolean;
  frame: number;
  /** Finishes at once. Nothing while a finger holds the page. */
  land?: () => void;
}

/** The pages of a book: turned by a tap, a key or a finger that holds the paper. */
export class Pages implements View {
  private readonly leaves: [Leaf, Leaf];
  private front = 0;
  private move: Move | undefined;
  private readonly flap: HTMLElement;
  private readonly fall: HTMLElement;
  private readonly cast: HTMLElement;
  /** The letter that stays on the screen when the letters grow or the window shrinks. */
  private anchor: number;
  private look: ReaderSettings;
  private key = '';
  private idle = 0;
  private readonly observer: ResizeObserver;
  private readonly end = new AbortController();

  constructor(
    private readonly host: HTMLElement,
    private readonly props: () => ViewProps,
  ) {
    const { ebook, start, look } = props();
    this.look = look;
    this.anchor = start;
    const onPictures = (leaf: Leaf) => leaf === this.leaf && this.settle();
    this.leaves = [new Leaf(host, ebook, onPictures), new Leaf(host, ebook, onPictures)];
    this.fall = part(host, 'bk-shade');
    this.cast = part(host, 'bk-shade');
    this.flap = part(host, 'bk-flap');
    this.rest();
    this.observer = new ResizeObserver(() => this.settle());
    this.observer.observe(host);
    this.listen();
  }

  private get leaf() {
    return this.leaves[this.front]!;
  }
  private get back() {
    return this.leaves[1 - this.front]!;
  }
  private get turning(): Turning {
    return calm() ? 'none' : this.look.turning;
  }

  /** Lays the page out again around the letter that it began with. */
  settle(look = this.look) {
    this.move?.land?.();
    this.drop();
    this.look = look;
    const { clientWidth, clientHeight } = this.host;
    if (!clientWidth || !clientHeight) return;
    const { size, face, leading, margin, spread } = look;
    this.key = [clientWidth, clientHeight, size, face, leading, margin, spread].join();
    const { ebook } = this.props();
    const section = sectionAt(ebook, this.anchor);
    this.leaf.load(section);
    this.leaf.lay(this.key, spread);
    this.leaf.show(this.leaf.pageOf(this.anchor - ebook.sections[section]!.start));
    this.rest();
    this.report();
  }

  pieces(): Piece[] {
    return this.leaves
      .filter(({ map }) => map)
      .map(({ own: { start, letters }, flow, map }) => ({
        ...{ start, letters, element: flow, map: map! },
      }));
  }

  go(place: number) {
    this.move?.land?.();
    this.drop();
    const before = this.leaf.shown().place;
    this.anchor = place;
    this.settle();
    if (this.leaf.shown().place === before) return;
    this.leaf.frame.animate(
      calm()
        ? { opacity: [0, 1] }
        : { opacity: [0, 1], transform: [`translateX(${place < before ? -28 : 28}px)`, 'none'] },
      { duration: calm() ? 120 : 300, easing: 'cubic-bezier(.2,.7,.2,1)' },
    );
  }

  reveal(from: number) {
    this.move?.land?.();
    const { place, until, section, page, count } = this.leaf.shown();
    if (from >= place && from < until) return;
    const { sections } = this.props().ebook;
    const isNext =
      from >= until &&
      (page < count - 1
        ? this.leaf.pageOf(from - sections[section]!.start) === page + 1
        : from === sections[section + 1]?.start);
    if (isNext) this.turn(1);
    else this.go(from);
  }

  turn(by: 1 | -1) {
    this.move?.land?.();
    this.drop();
    if (!this.prepare(by)) return false;
    if (this.turning === 'none') this.swap();
    else {
      const move = this.begin(by, false, by > 0 ? 0 : 1);
      this.play(move, by > 0 ? 1 : 0, true, this.turning === 'curl' ? 620 : 380, roll);
    }
    return true;
  }

  /** Puts the next page on the leaf that nobody sees. */
  private prepare(by: 1 | -1) {
    const { ebook, label } = this.props();
    const { section, page, count } = this.leaf;
    const isInside = by > 0 ? page < count - 1 : page > 0;
    const next = isInside ? section : section + by;
    if (!ebook.sections[next]) return false;
    const { back } = this;
    back.load(next);
    back.lay(this.key, this.look.spread);
    back.show(isInside ? page + by : by > 0 ? 0 : back.count - 1);
    back.write(label(back.shown()));
    this.props().onPieces();
    return true;
  }

  private begin(by: 1 | -1, top: boolean, at: number): Move {
    const [over, under] = by > 0 ? [this.leaf, this.back] : [this.back, this.leaf];
    this.move = { by, over, under, top, at, lift: 0, frame: 0 };
    this.pose(this.move);
    return this.move;
  }

  /** Lets the page go. `isTurned` says whether the other one stays. */
  private play(move: Move, to: number, isTurned: boolean, time: number, curve = ease) {
    const { at, lift } = move;
    const isFree = curve === roll;
    const begin = performance.now();
    move.land = () => {
      cancelAnimationFrame(move.frame);
      this.move = undefined;
      if (isTurned) this.swap();
      else this.rest();
    };
    if (this.turning === 'none') return move.land();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begin) / time));
      if (t >= 1) return move.land!();
      const eased = curve(t);
      move.at = at + (to - at) * eased;
      // Nobody holds the corner, so it takes the way that a hand would.
      move.lift = isFree
        ? Math.sin(Math.PI * eased) * this.host.clientHeight * 0.14
        : lift * (1 - eased);
      this.pose(move);
      move.frame = requestAnimationFrame(tick);
    };
    move.frame = requestAnimationFrame(tick);
  }

  private pose({ over, under, at, lift, top }: Move) {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    for (const leaf of [over, under]) leaf.root.style.visibility = 'visible';
    over.root.style.zIndex = '2';
    under.root.style.zIndex = '1';
    if (this.turning === 'slide') {
      over.root.style.transform = `translateX(${-at * width}px)`;
      under.root.style.transform = `translateX(${(1 - at) * width}px)`;
      return;
    }
    under.root.style.transform = '';
    if (this.turning !== 'curl') {
      over.root.style.transform = `translateX(${-at * width}px)`;
      over.root.style.boxShadow = `0 0 34px ${shade(0.32 * Math.min(1, (1 - at) * 6))}`;
      return;
    }
    const corner = top ? 0 : height;
    const fold = foldAt(width, height, top, [
      width - 2 * width * at,
      corner + (top ? lift : -lift),
    ]);
    const parts = [this.flap, this.fall, this.cast];
    for (const one of parts) one.style.visibility = fold ? 'visible' : 'hidden';
    if (!fold) {
      over.root.style.clipPath = '';
      return;
    }
    const { kept, flap, on, way, edge, out } = fold;
    over.root.style.clipPath = kept.length > 2 ? polygon(kept) : 'inset(100%)';
    // The box is larger than the page, because the paper leaves it. The page cuts what is outside.
    const box: Point = [width * 2, height * 3];
    const inBox = ([x, y]: Point): Point => [x + width, y + height];
    // The last of a shadow is gone before the paper is.
    const near = Math.min(1, (1 - at) * 5) * Math.min(1, at * 12);
    this.flap.style.clipPath = polygon(flap, width, height);
    // Light falls on the round of the paper: dark in the fold, bright beside it, then flat.
    const bend = Math.max(24, Math.min(width * 0.32, 160));
    this.flap.style.backgroundImage = shadeFrom(
      box,
      inBox(on),
      [-way[0], -way[1]],
      [
        [shade(0.22), 0],
        ['rgb(255 255 255 / 0.16)', bend * 0.3], // design: the light on bent paper
        [shade(0.05), bend * 0.75],
        [shade(0.02), bend],
      ],
    );
    this.fall.style.clipPath = polygon(
      [
        [0, 0],
        [width, 0],
        [width, height],
        [0, height],
      ],
      width,
      height,
    );
    this.fall.style.backgroundImage = shadeFrom(box, inBox(on), way, [
      ['transparent', 0],
      [shade(0.3 * near), 0],
      ['transparent', bend * 0.55],
    ]);
    this.cast.style.clipPath = kept.length > 2 ? polygon(kept, width, height) : 'inset(100%)';
    this.cast.style.backgroundImage = shadeFrom(box, inBox(edge), out, [
      ['transparent', 0],
      [shade(0.22 * near), 0],
      ['transparent', 26],
    ]);
  }

  /** The other leaf is the page now. */
  private swap() {
    this.front = 1 - this.front;
    this.anchor = this.leaf.shown().place;
    this.rest();
    this.report();
  }

  /** The page lies flat, and nothing else is to be seen. */
  private rest() {
    this.leaves.forEach(({ root }, at) => {
      root.style.cssText = `visibility: ${at === this.front ? 'visible' : 'hidden'}`;
    });
    for (const one of [this.flap, this.fall, this.cast]) one.style.visibility = 'hidden';
  }

  private report() {
    const { ebook, label, onShown, onPieces } = this.props();
    const shown = this.leaf.shown();
    this.leaf.write(label(shown));
    onPieces();
    onShown(shown);
    // The next chapter is laid out while nobody waits for it.
    clearTimeout(this.idle);
    this.idle = window.setTimeout(() => {
      if (this.move || !this.key) return;
      const { section, page, count } = this.leaf;
      const next = page >= count - 1 && ebook.sections[section + 1] ? section + 1 : section;
      this.back.load(next);
      this.back.lay(this.key, this.look.spread);
      onPieces();
    }, 260);
  }
  /** The words around the text again, for example in another language. */
  relabel() {
    if (this.leaf.map) this.leaf.write(this.props().label(this.leaf.shown()));
  }

  /** Someone let go of a page that is not on its way yet. */
  private drop() {
    if (!this.move) return;
    cancelAnimationFrame(this.move.frame);
    this.move = undefined;
    this.rest();
  }

  /** A finger takes the page along. A mouse marks words instead. */
  private listen() {
    const { host } = this;
    const { signal } = this.end;
    let from: { x: number; y: number; id: number } | undefined;
    let held: Move | undefined;
    let last = { x: 0, time: 0, speed: 0 };
    const width = () => host.clientWidth || 1;
    const stop = (isTurned: boolean) => {
      const move = held;
      held = undefined;
      from = undefined;
      if (!move || this.move !== move) return;
      const to = move.by > 0 === isTurned ? 1 : 0;
      this.play(move, to, isTurned, 180 + 240 * Math.abs(to - move.at));
      if (isTurned) this.props().onTurn(move.by);
    };
    host.addEventListener(
      'pointerdown',
      ({ pointerType, isPrimary, clientX: x, clientY: y, pointerId: id, timeStamp: time }) => {
        if (!isPrimary) return stop(false);
        from = pointerType === 'mouse' ? undefined : { x, y, id };
        last = { x, time, speed: 0 };
      },
      { signal },
    );
    host.addEventListener(
      'pointermove',
      (event) => {
        if (!from || event.pointerId !== from.id) return;
        const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
        if (!held) {
          if (Math.abs(dx) < 10) return;
          // Words are being marked, or someone moves up and down.
          if (Math.abs(dy) > Math.abs(dx) || !getSelection()?.isCollapsed) {
            from = undefined;
            return;
          }
          const by = dx < 0 ? 1 : -1;
          this.move?.land?.();
          this.drop();
          if (!this.prepare(by)) {
            from = undefined;
            return;
          }
          host.setPointerCapture(event.pointerId);
          const { top, height } = host.getBoundingClientRect();
          held = this.begin(by, from.y - top < height * 0.4, by > 0 ? 0 : 1);
        }
        const time = Math.max(1, event.timeStamp - last.time);
        last = { x: event.clientX, time: event.timeStamp, speed: (event.clientX - last.x) / time };
        const { left } = host.getBoundingClientRect();
        const way = Math.max(0, held.by > 0 ? -dx : dx);
        const start = from.x - left;
        // The corner follows the finger, which cannot leave the glass.
        const room =
          this.turning !== 'curl' ? width() : held.by > 0 ? start + width() : 2 * width() - start;
        held.at = held.by > 0 ? Math.min(1, way / room) : Math.max(0, 1 - way / room);
        held.lift =
          held.by > 0 ? Math.min(host.clientHeight * 0.5, Math.max(0, held.top ? dy : -dy)) : 0;
        if (this.turning === 'none') return;
        this.pose(held);
      },
      { signal },
    );
    host.addEventListener(
      'pointerup',
      ({ timeStamp }) => {
        if (!held) {
          from = undefined;
          return;
        }
        const far = held.by > 0 ? held.at : 1 - held.at;
        // A finger that rested before it let go is not quick any more.
        const speed = timeStamp - last.time > 90 ? 0 : last.speed * -held.by;
        stop(speed > 0.2 || (speed > -0.2 && far > 0.16));
      },
      { signal },
    );
    host.addEventListener('pointercancel', () => stop(false), { signal });
  }

  close() {
    this.end.abort();
    this.observer.disconnect();
    clearTimeout(this.idle);
    if (this.move) cancelAnimationFrame(this.move.frame);
    this.host.replaceChildren();
  }
}
