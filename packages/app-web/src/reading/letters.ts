/**
 * Turns letters of a text into places on the screen and back. In pages the text flows in columns
 * beside each other, so what comes later stands further to the right (`left`). In a text that
 * scrolls it stands further down (`top`).
 */
export function measure(flow: HTMLElement, side: 'left' | 'top' = 'left') {
  const nodes: { node: Text; start: number }[] = [];
  const walker = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT);
  let letters = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push({ node, start: letters });
    letters += node.length;
  }
  const at = (offset: number) => {
    let [low, high] = [0, nodes.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (nodes[middle]!.start <= offset) low = middle;
      else high = middle - 1;
    }
    const found = nodes[low];
    return found && { ...found, inside: Math.min(offset - found.start, found.node.length) };
  };
  const range = (from: number, to: number) => {
    const [first, last] = [at(from), at(Math.max(from, to - 1))];
    if (!first || !last) return undefined;
    const made = document.createRange();
    made.setStart(first.node, Math.min(first.inside, first.node.length));
    made.setEnd(last.node, Math.min(last.inside + 1, last.node.length));
    return made;
  };
  /** How far a letter stands from the start of the text. */
  const placeOf = (offset: number) => {
    const box = range(offset, offset + 1)?.getClientRects()[0];
    return box && box[side] - flow.getBoundingClientRect()[side];
  };
  return {
    letters,
    range,
    placeOf,
    /** The first letter that stands at or behind this place. */
    letterAt(edge: number) {
      let [low, high] = [0, Math.max(0, letters - 1)];
      while (low < high) {
        const middle = (low + high) >> 1;
        // Signs without a box, such as a line break, stand where the next letter does.
        let probe = middle;
        let place = placeOf(probe);
        while (place === undefined && probe < high) place = placeOf(++probe);
        if (place !== undefined && place < edge - 1) low = Math.max(middle, probe) + 1;
        else high = middle;
      }
      return Math.min(low, letters);
    },
    /** How many letters stand before this point of the page. */
    offsetOf(node: Node, inside: number) {
      const before = document.createRange();
      before.setStart(flow, 0);
      before.setEnd(node, inside);
      const [first] = nodes;
      if (!first) return 0;
      const known = nodes.find((one) => one.node === node);
      return known ? known.start + inside : before.toString().length;
    },
  };
}
export type Measure = ReturnType<typeof measure>;

/** The words of a range as someone would copy them, with a new line for each paragraph. */
export function wordsOf(range: Range) {
  const holder = document.createElement('div');
  holder.append(range.cloneContents());
  for (const small of holder.querySelectorAll('rt, rp')) small.remove();
  for (const block of holder.querySelectorAll(
    'p, h1, h2, h3, h4, h5, h6, li, div, blockquote, figcaption, pre, td, th',
  ))
    block.append('\n');
  return holder.textContent.replace(/\s*\n\s*/g, '\n').trim();
}
