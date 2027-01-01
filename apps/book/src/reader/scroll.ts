import { measure, type Measure } from '@tupa/app-web/reading';
import { calm } from '@tupa/controls';
import type { ReaderSettings } from './settings';
import { loadPictures, sectionAt, type Piece, type Shown, type View, type ViewProps } from './view';

interface Block {
  section: number;
  element: HTMLElement;
  map: Measure | undefined;
}

/**
 * The whole book as one long page. Only the sections around the one that is read are there, and more
 * of them come before someone can see the end.
 */
export class Scroll implements View {
  private readonly strip: HTMLElement;
  private readonly foot: { left: HTMLElement; right: HTMLElement };
  private blocks: Block[] = [];
  private anchor: number;
  private frame = 0;
  private size = '';
  private rest = 0;
  /** It moves by itself, so nobody has turned anything. */
  private isMoving = false;
  private readonly observer: ResizeObserver;
  private readonly end = new AbortController();

  constructor(
    private readonly host: HTMLElement,
    private readonly props: () => ViewProps,
  ) {
    this.anchor = props().start;
    this.strip = document.createElement('div');
    this.strip.className = 'bk-strip';
    this.strip.tabIndex = -1;
    const foot = document.createElement('p');
    foot.className = 'bk-foot';
    const [left, right] = [document.createElement('span'), document.createElement('span')];
    foot.append(left, right);
    this.foot = { left, right };
    host.append(this.strip, foot);
    const { signal } = this.end;
    this.strip.addEventListener(
      'scroll',
      () => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => this.look());
      },
      { signal, passive: true },
    );
    this.observer = new ResizeObserver(() => {
      const size = `${host.clientWidth} ${host.clientHeight}`;
      if (size === this.size) return;
      this.size = size;
      this.settle();
    });
    this.observer.observe(host);
  }

  private get sections() {
    return this.props().ebook.sections;
  }
  private mapOf(block: Block) {
    return (block.map ??= measure(block.element, 'top'));
  }
  private topOf({ element }: Block) {
    return element.offsetTop;
  }
  /** Where the first line of the screen stands, below the edge that the clock of a phone covers. */
  private get edge() {
    return Number.parseFloat(getComputedStyle(this.strip).paddingTop) || 0;
  }

  private make(section: number): Block {
    const element = document.createElement('div');
    element.className = 'bk-flow';
    const { ebook } = this.props();
    element.replaceChildren(...this.sections[section]!.make().childNodes);
    const block: Block = { section, element, map: undefined };
    // What comes in above the lines that are read must not move them.
    loadPictures(element, ebook, () => element.isConnected && this.hold(() => {}));
    return block;
  }

  /** Changes something above the text without moving the line that is read. */
  private held: { block: Block; top: number } | undefined;
  private hold(change: () => void) {
    const { held } = this;
    change();
    if (held?.block.element.isConnected)
      this.strip.scrollTop += this.topOf(held.block) - this.strip.scrollTop - held.top;
    this.remember();
  }
  private remember() {
    const { scrollTop } = this.strip;
    const block = this.current();
    if (block) this.held = { block, top: this.topOf(block) - scrollTop };
  }
  private current() {
    const line = this.strip.scrollTop + this.edge + 1;
    return (
      this.blocks.find((one) => this.topOf(one) + one.element.offsetHeight > line) ??
      this.blocks.at(-1)
    );
  }

  /** Lays the text out again, for example with other letters. */
  settle(_look?: ReaderSettings) {
    if (!this.host.clientHeight) return;
    for (const block of this.blocks) block.map = undefined;
    this.go(this.anchor, true);
  }

  go(place: number, isSame = false) {
    const section = sectionAt(this.props().ebook, place);
    let block = this.blocks.find((one) => one.section === section);
    if (!block) {
      block = this.make(section);
      this.blocks = [block];
      this.strip.replaceChildren(block.element);
    }
    this.anchor = place;
    this.held = undefined;
    const local = place - this.sections[section]!.start;
    const at = () =>
      local ? this.topOf(block) + (this.mapOf(block).placeOf(local) ?? 0) : this.topOf(block);
    this.fill();
    // The first screens above and below have to be there before the place can be found.
    this.strip.scrollTop = at() - this.edge;
    this.remember();
    this.fill();
    this.look(true);
    this.anchor = place;
    if (isSame) return;
    this.strip.animate({ opacity: [0, 1] }, { duration: calm() ? 120 : 260, easing: 'ease' });
  }

  /** Brings the next sections before someone comes to the end, and takes those away that are far. */
  private fill() {
    const { strip } = this;
    const screen = strip.clientHeight || 1;
    let changed = false;
    const last = () => this.blocks.at(-1)!;
    while (
      last().section < this.sections.length - 1 &&
      strip.scrollHeight - strip.scrollTop < screen * 3
    ) {
      const next = this.make(last().section + 1);
      this.blocks.push(next);
      strip.append(next.element);
      changed = true;
    }
    this.remember();
    while (this.blocks[0]!.section > 0 && strip.scrollTop < screen) {
      const next = this.make(this.blocks[0]!.section - 1);
      this.hold(() => {
        this.blocks.unshift(next);
        strip.prepend(next.element);
      });
      changed = true;
    }
    while (
      this.blocks.length > 3 &&
      this.topOf(this.blocks[1]!) < strip.scrollTop - screen * 6 &&
      this.blocks[1] !== this.current()
    ) {
      const gone = this.blocks[0]!;
      this.hold(() => {
        this.blocks.shift();
        gone.element.remove();
      });
      changed = true;
    }
    while (this.blocks.length > 3 && this.topOf(last()) > strip.scrollTop + screen * 8) {
      this.blocks.pop()!.element.remove();
      changed = true;
    }
    if (changed) this.props().onPieces();
  }

  private look(isFirst = false) {
    const { label, onShown, onTurn } = this.props();
    if (!isFirst) this.fill();
    this.remember();
    const shown = this.shown();
    if (!shown) return;
    const before = this.anchor;
    this.anchor = shown.place;
    const { left, right } = label(shown);
    this.foot.left.textContent = left;
    this.foot.right.textContent = right;
    if (!isFirst && !this.isMoving && Math.abs(shown.place - before) > 0)
      onTurn(shown.place > before ? 1 : -1);
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => (this.isMoving = false), 160);
    onShown(shown);
  }

  private shown(): Shown | undefined {
    const { strip, edge } = this;
    const block = this.current();
    if (!block) return undefined;
    const top = strip.scrollTop + edge;
    const bottom = strip.scrollTop + strip.clientHeight;
    const letterAt = (one: Block, line: number) => {
      const { start, letters } = this.sections[one.section]!;
      const local = line - this.topOf(one);
      if (local <= 2) return start;
      return start + Math.min(letters - 1, this.mapOf(one).letterAt(local));
    };
    const below = this.blocks.findLast((one) => this.topOf(one) < bottom) ?? block;
    const isEnd =
      this.blocks.at(-1)!.section === this.sections.length - 1 && bottom >= strip.scrollHeight - 6;
    const { start, letters } = this.sections[below.section]!;
    return {
      ...{ place: letterAt(block, top), section: block.section, page: 0, count: 1 },
      until: isEnd
        ? start + letters
        : this.topOf(below) + below.element.offsetHeight <= bottom
          ? start + letters
          : letterAt(below, bottom),
      isFirst: this.blocks[0]!.section === 0 && strip.scrollTop <= 4,
      isLast: isEnd,
    };
  }

  pieces(): Piece[] {
    return this.blocks.map((block) => ({
      ...{ start: this.sections[block.section]!.start, element: block.element },
      ...{ letters: this.sections[block.section]!.letters, map: this.mapOf(block) },
    }));
  }

  turn(by: 1 | -1) {
    const { strip, edge } = this;
    if (by > 0 && this.shown()?.isLast) return false;
    if (by < 0 && this.shown()?.isFirst) return false;
    // Two lines stay, so that the eyes find their way.
    const line = Number.parseFloat(getComputedStyle(this.blocks[0]!.element).lineHeight) || 30;
    this.isMoving = true;
    strip.scrollBy({
      top: by * (strip.clientHeight - edge - line * 2),
      behavior: calm() ? 'instant' : 'smooth',
    });
    return true;
  }

  reveal(from: number) {
    const section = sectionAt(this.props().ebook, from);
    const block = this.blocks.find((one) => one.section === section);
    if (!block) return this.go(from);
    const { scrollTop, clientHeight } = this.strip;
    const local = from - this.sections[section]!.start;
    const line = this.topOf(block) + (this.mapOf(block).placeOf(local) ?? 0) - scrollTop;
    if (line > this.edge && line < clientHeight * 0.72) return;
    this.isMoving = true;
    this.strip.scrollBy({
      top: line - Math.max(this.edge, clientHeight * 0.2),
      behavior: calm() ? 'instant' : 'smooth',
    });
  }

  private left = 0;
  creep(by: number) {
    this.left += by;
    const whole = Math.trunc(this.left);
    if (!whole) return;
    this.left -= whole;
    this.isMoving = true;
    this.strip.scrollTop += whole;
  }

  relabel() {
    const shown = this.shown();
    if (!shown) return;
    const { left, right } = this.props().label(shown);
    this.foot.left.textContent = left;
    this.foot.right.textContent = right;
  }

  close() {
    this.end.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.rest);
    this.host.replaceChildren();
  }
}
