// These functions run inside the page, so each one stands alone.

/**
 * Finds words that do not fit. `end` says that the page is scrolled to its end, where nothing may
 * stay hidden under what floats.
 */
export function findProblems({ end = false } = {}) {
  const problems = [];
  const add = (rule, element, detail) => {
    const text = (element.innerText || element.textContent || '').trim().replaceAll(/\s+/g, ' ');
    problems.push({ rule, text: text.slice(0, 60), detail });
  };
  const styles = new Map();
  const style = (element) => {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  };
  const parents = (element) => {
    const list = [];
    for (let at = element; at && at !== document.documentElement; at = at.parentElement)
      list.push(at);
    return list;
  };
  // A sheet covers the page, so only the sheet counts.
  const scope = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const [width, height] = [innerWidth, innerHeight];

  if (document.documentElement.scrollWidth > width + 1)
    problems.push({
      rule: 'Wider than the screen',
      text: document.title,
      detail: `${document.documentElement.scrollWidth - width} pixels too wide`,
    });

  // Even a still value needs a window for the next and previous digits.
  for (const number of scope.querySelectorAll('.t-roll')) {
    if (number.checkVisibility() && style(number).overflowY === 'visible')
      add('Unbounded rolling number', number, 'Moving digits can paint on adjacent lines.');
  }

  // A file that did not come leaves the sign of the browser for a missing picture.
  for (const picture of scope.querySelectorAll('img[src]'))
    if (
      picture.complete &&
      !picture.naturalWidth &&
      picture.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      add('A picture that did not come', picture, new URL(picture.src).pathname.slice(0, 60));

  // Someone who listens to the page jumps to the main part of it. Two of them, and they have to guess.
  const mains = document.querySelectorAll('main');
  if (mains.length !== 1)
    problems.push({ rule: 'Not one main part', text: document.title, detail: `${mains.length}` });

  // The wall draws what stands in its windows. Whatever still shows there looks pasted on.
  for (const flat of scope.querySelectorAll('[data-drawn] [data-opening] :is(svg, img, span)'))
    if (flat.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      add('Lies flat on the wall', flat, 'Let Wall draw it: an Icon, an Avatar or data-view');

  // A window in the wall is a second way. Someone who takes it for a picture needs the first one.
  const wordsOf = (one) =>
    [one.getAttribute('aria-label'), one.closest('label, tr, li')?.innerText, one.innerText]
      .join(' ')
      .toLowerCase();
  const isPlain = (one) =>
    !one.closest('.t-wall, [aria-hidden=true]') &&
    one.checkVisibility({ visibilityProperty: true });
  const plain = [...scope.querySelectorAll('button, a, input')].filter(isPlain);
  // In prose an underline explains a link. A stack of them in one list row
  // makes separate targets look like parts of the same sentence.
  const underlined = new Set();
  for (const action of plain) {
    const row = action.closest('li, [role=listitem]');
    if (!row || !style(action).textDecorationLine.includes('underline')) continue;
    if (style(action).display === 'inline' || action.offsetHeight < 44 || action.matches(':hover'))
      continue;
    if (underlined.has(row))
      add(
        'Stacked underlined actions',
        row,
        'Group the name and count and mark destinations with a chevron.',
      );
    underlined.add(row);
  }
  for (const picture of scope.querySelectorAll('.t-wall :is(a, button)')) {
    if (!picture.checkVisibility()) continue;
    const name =
      picture.getAttribute('aria-label') ??
      picture.querySelector('[data-band]')?.firstChild?.textContent;
    const hasTwin = plain.some(
      (one) =>
        (picture.href && one.href === picture.href) ||
        (name && wordsOf(one).includes(name.trim().toLowerCase())),
    );
    if (!hasTwin)
      add('Only a picture does this', picture, 'Add an ordinary control with the same words');
  }

  // Someone chooses at a glance or not at all: few buttons, and none that leads to nothing.
  for (const group of scope.querySelectorAll('[role=group]')) {
    const chips = [...group.querySelectorAll('.t-chip')].filter((one) =>
      one.checkVisibility({ visibilityProperty: true }),
    );
    if (chips.length > 8)
      add(
        'Too many choices',
        group,
        `${chips.length} buttons. Put the rest behind one (ChipSelect)`,
      );
    const seen = new Set();
    for (const chip of chips) {
      const count = chip.querySelector('small')?.textContent;
      const name = chip.innerText
        .replace(count ?? '', '')
        .trim()
        .toLowerCase();
      if (count === '0' && !chip.matches('[aria-pressed=true], [data-on]'))
        add('A choice with nothing in it', chip, 'Leave it out');
      if (seen.has(name)) add('Two choices with one name', chip, 'Make them one');
      seen.add(name);
    }
  }

  const words = [];
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!node.data.trim() || /^(SCRIPT|STYLE|TITLE)$/.test(element.tagName)) continue;
    if (element.closest('svg, [inert], details:not([open]) > :not(summary)')) continue;
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // Of a preview that may be cut, only what is above its edge is there for anyone.
    const cut = element.closest('[data-may-cut]')?.getBoundingClientRect().bottom ?? Infinity;
    const boxes = [...range.getClientRects()]
      .map(({ x, y, width, height }) => new DOMRect(x, y, width, Math.min(height, cut - y)))
      .filter((box) => box.width > 1 && box.height > 1);
    if (!boxes.length) continue;
    const up = parents(element);
    // For screen readers only.
    if (up.some((one) => one.offsetWidth <= 1 && one.offsetHeight <= 1)) continue;
    words.push({ node, element, boxes, up });
  }

  const pinned = (up) => up.find((one) => /fixed|sticky/.test(style(one).position));
  const titles = [...document.querySelectorAll('h1')].map((title) => title.textContent);
  for (const { node, element, boxes, up } of words) {
    // A toolbar may shorten the title that stands in full on the page.
    const mayCut =
      element.closest('[data-may-cut], input, textarea') ||
      (pinned(up) && titles.some((title) => title.includes(node.data.trim())));
    for (const parent of up) {
      const { overflowX, overflowY, textOverflow, webkitLineClamp } = style(parent);
      if (overflowX === 'visible' && overflowY === 'visible' && parent.tagName !== 'DIALOG')
        continue;
      const box = parent.getBoundingClientRect();
      const scrollsX = /auto|scroll/.test(overflowX);
      const scrollsY = /auto|scroll/.test(overflowY);
      const isShort =
        (textOverflow === 'ellipsis' && parent.scrollWidth > parent.clientWidth + 1) ||
        (webkitLineClamp !== 'none' && parent.scrollHeight > parent.clientHeight + 2);
      const isCut = boxes.some(
        (word) =>
          (!scrollsX &&
            overflowX !== 'visible' &&
            (word.right > box.right + 1.5 || word.left < box.left - 1.5)) ||
          (!scrollsY && overflowY !== 'visible' && word.bottom > box.bottom + word.height * 0.3),
      );
      if ((isShort || isCut) && !mayCut) {
        add('Cut off', element);
        break;
      }
      // An open sheet lies above the page, so nothing around it cuts it.
      if (scrollsX || scrollsY || parent.tagName === 'DIALOG') break;
    }
  }

  // Beyond the left edge nobody can scroll, and the page is not even wider for it. What scrolls by
  // itself may hold more than fits, but has to stand on the screen as a whole.
  for (const { element, boxes, up } of words) {
    const frame = up.findLast((one) => one !== document.body && style(one).overflowX !== 'visible');
    const seen = frame ? [frame.getBoundingClientRect()] : boxes;
    const over = Math.max(...seen.map((box) => Math.max(-box.left, box.right - width)));
    if (over > 1) add('Outside the screen', element, `${Math.round(over)} pixels`);
  }

  // 3 PM is one thing, so its two parts stand on one line.
  const halves = /(?:^|[\s\d])([AP]M|[ap]\.\s?m\.)(?!\p{L})|[上下]午|午[前後]|오[전후]/u;
  const digits = /\d{1,2}(?:[:.]\d{2})?/;
  for (const [index, { node, element, boxes, up }] of words.entries()) {
    const half = halves.exec(node.data)?.[0];
    if (!half) continue;
    const middle = (box) => (box.top + box.bottom) / 2;
    const alone = node.data.trim() === half.trim();
    const other = [words[index - 1], words[index + 1]].find(
      (one) =>
        one &&
        up.slice(0, 3).includes(one.up[1]) &&
        digits.exec(one.node.data)?.[0] === one.node.data.trim(),
    );
    const parts = alone && other ? [boxes[0], other.boxes[0]] : boxes;
    const apart = Math.max(...parts.map(middle)) - Math.min(...parts.map(middle));
    if ((alone ? other : /^\S+\s\S+$/.test(node.data.trim())) && apart > boxes[0].height * 0.6)
      add('Time on two lines', alone ? element.parentElement : element);
  }

  // Something pinned that is taller than the screen never shows its end.
  const tall = new Set();
  for (const { up } of words) {
    const one = pinned(up);
    if (!one || tall.has(one) || one.closest('dialog')) continue;
    tall.add(one);
    const { position, top, overflowY } = style(one);
    if (/auto|scroll/.test(overflowY)) continue;
    const from = position === 'sticky' ? parseFloat(top) || 0 : one.getBoundingClientRect().top;
    if (position === 'sticky' && top === 'auto') continue;
    const over = Math.round(from + one.offsetHeight - height);
    if (over > 1) add('Stands still but does not fit', one, `${over} pixels too tall`);
  }

  // A label or button has the same room on both sides. An icon may stand a little closer to its edge.
  const labels = new Set(words.flatMap(({ up }) => up.slice(0, 4)));
  for (const one of labels) {
    const { borderTopLeftRadius, display } = style(one);
    const box = one.getBoundingClientRect();
    const isPill =
      box.height > 20 && box.height < 64 && parseFloat(borderTopLeftRadius) >= box.height / 2 - 1;
    // A field or a row as wide as its place begins at the left and ends anywhere.
    const isRow = box.width > one.parentElement.clientWidth * 0.9 && box.width > 200;
    if (!isPill || isRow || display === 'inline' || one.closest('.t-field, label')) continue;
    // A row that scrolls goes on past its edge.
    if (one.scrollWidth > one.clientWidth + 1 && /auto|scroll/.test(style(one).overflowX)) continue;
    // In a row of buttons the buttons count. “Fri” and “Wed” leave different room in equal ones.
    const buttons = [...one.querySelectorAll('button, a')];
    const inside = (
      buttons.length > 1
        ? buttons.map((part) => part.getBoundingClientRect())
        : [
            ...words.filter(({ element }) => one.contains(element)).flatMap(({ boxes }) => boxes),
            ...[...one.querySelectorAll('svg, img')].map((part) => part.getBoundingClientRect()),
          ]
    ).filter(({ width }) => width > 1);
    const left = Math.min(...inside.map((part) => part.left)) - box.left;
    const right = box.right - Math.max(...inside.map((part) => part.right));
    if (left > 0 && right > 0 && Math.abs(left - right) > (one.querySelector('svg, img') ? 14 : 6))
      add(
        'More room on one side',
        one,
        `${Math.round(left)} pixels left, ${Math.round(right)} right`,
      );
  }

  // Examples are hidden from screen readers, but still visible to the person
  // typing. In a narrow field the second line used to escape below the box.
  for (const example of scope.querySelectorAll('.t-multiline .t-field-example')) {
    if (!example.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const field = example.closest('.t-field-box').getBoundingClientRect();
    const text = example.getBoundingClientRect();
    if (
      text.bottom > field.bottom + 1 ||
      text.right > field.right + 1 ||
      text.left < field.left - 1
    )
      add('Example cut off', example, 'Keep every line inside the field');
  }

  // A rule for longer text once made the field of a destination three lines tall while it was empty.
  for (const field of scope.querySelectorAll('.t-field-box')) {
    if (!field.checkVisibility() || field.querySelector('textarea, .t-token')) continue;
    const tall = Math.round(field.getBoundingClientRect().height);
    if (tall > 80) add('A field taller than its line', field, `${tall} pixels`);
  }

  // Every icon is a block of its own. In a line of words it then pushes them below it.
  for (const icon of scope.querySelectorAll('.t-icon')) {
    const line = icon.parentElement;
    const words = [...line.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.data.trim(),
    );
    if (!words || !/^(block|inline|inline-block)$/.test(style(line).display)) continue;
    if (!icon.checkVisibility() || !/block|flex/.test(style(icon).display)) continue;
    const range = document.createRange();
    range.selectNodeContents(words);
    if (icon.getBoundingClientRect().bottom <= range.getBoundingClientRect().top + 4)
      add('An icon above its words', line, 'Put them beside each other');
  }

  // Words about a field keep away from it, above and below. What is inside belongs to the field.
  const fields = [
    ...scope.querySelectorAll('.t-field-box, .t-segmented, .t-icon-choice, .t-stepper, textarea'),
  ].filter(
    (field) =>
      field.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !field.parentElement.closest('.t-field-box'),
  );
  for (const field of fields) {
    const whole = field.getBoundingClientRect();
    // What scrolls away fades at the padding of the part that scrolls, before the words outside of it.
    const part = field.closest('.t-sheet-body');
    const end = part && part.getBoundingClientRect().bottom - parseFloat(style(part).paddingBottom);
    const seen = {
      ...{ left: whole.left, right: whole.right, top: whole.top },
      bottom: Math.min(whole.bottom, end ?? Infinity),
    };
    for (const { element, boxes, up } of words) {
      const box = part?.contains(element) ? whole : seen;
      if (field.contains(element) || pinned(up) !== pinned(parents(field))) continue;
      // The fields of a sheet scroll beneath its footer.
      if (element.closest('.t-sheet-footer') && !field.closest('.t-sheet-footer')) continue;
      const gaps = boxes
        .filter((word) => word.right > box.left && word.left < box.right)
        .map((word) => Math.max(word.top - box.bottom, box.top - word.bottom));
      const gap = Math.round(Math.min(...gaps));
      // Far below zero it lies on the field, such as a button in it.
      if (gap > -12 && gap < 8) add('Too close to a field', element, `${gap} pixels instead of 8`);
    }
  }

  // The name of a field, a button or a choice stays on one line while it is short. What people wrote
  // themselves stands in <b> or a heading and may wrap, and so may facts in a row, such as
  // “TU 219 · Seat 21A”.
  const lengthOf = (text) =>
    // Signs of Chinese, Japanese and Korean are twice as wide.
    [...text].length +
    (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? [])
      .length;
  for (const one of scope.querySelectorAll('button, legend, label, summary, dt, .t-field-label')) {
    const own = words.filter(({ element }) => one.contains(element));
    for (const { node, element, boxes } of own) {
      const isShort =
        lengthOf(node.data.trim()) < 20 &&
        !/@| · /.test(node.data) &&
        !element.closest('b, h1, h2, h3, h4') &&
        // An amount below a name is a fact too.
        !(element.closest('small') && /\d/.test(node.data)) &&
        // Below a window there is room for a few lines, but no word may come apart.
        !(element.closest('.t-band') && node.data.trim().includes(' '));
      if (isShort && boxes.some((word) => word.top > boxes[0].bottom - 4))
        add('A short label on two lines', element);
    }
  }

  // The one button of a row stays beside its words. They wrap before it goes to a line of its own.
  for (const button of scope.querySelectorAll('.t-button')) {
    const row = button.parentElement;
    const others = [...row.children].filter((one) => one !== button && one.checkVisibility());
    const { display, flexDirection, flexWrap } = style(row);
    if (!/flex/.test(display) || !/^row/.test(flexDirection) || flexWrap === 'nowrap') continue;
    // Several buttons share the room as they can.
    if (!others.length || others.some((one) => one.matches('button, a, .t-button'))) continue;
    // Below a whole sentence is a good place.
    if (!button.checkVisibility() || others.map((one) => one.innerText).join('').length > 40)
      continue;
    const { top } = button.getBoundingClientRect();
    if (others.every((one) => one.getBoundingClientRect().bottom <= top + 1))
      add('A button below its words', button);
  }

  // Cards that lead somewhere are equals: one height for all of a list, and their titles on one line.
  const lists = new Map();
  for (const card of scope.querySelectorAll('a[href] > .t-card')) {
    const list = card.parentElement.parentElement;
    if (card.checkVisibility()) lists.set(list, [...(lists.get(list) ?? []), card]);
  }
  for (const cards of lists.values()) {
    const heights = cards.map((card) => card.getBoundingClientRect().height);
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    if (high - low > 1)
      add(
        'Cards of different heights',
        cards[heights.indexOf(low)],
        `${Math.round(low)} pixels beside ${Math.round(high)}`,
      );
    const rows = new Map();
    for (const card of cards) {
      const title = card.querySelector('h2, h3');
      // A title alone stands in the middle.
      if (!title?.nextElementSibling?.textContent.trim()) continue;
      const row = Math.round(card.getBoundingClientRect().top);
      const top = title.getBoundingClientRect().top;
      const first = rows.get(row) ?? top;
      rows.set(row, first);
      if (Math.abs(top - first) > 1)
        add(
          'Titles of a row at different heights',
          card,
          `${Math.round(top - first)} pixels apart`,
        );
    }
  }

  // On the first screen of an app, the mark, the title and the cards begin and end on the same lines.
  const home = scope.querySelector('.a-home');
  if (home) {
    // At the end of a short list, the save confirmation sits 12px above the plus.
    // Leave room for its 54px body without covering the theme switch.
    const slot = document.querySelector('.t-dock-slot');
    const links = home.querySelector(':scope > footer nav');
    if (end && slot && links && innerWidth < 1280 && slot.getClientRects().length) {
      const space = slot.getBoundingClientRect().top - links.getBoundingClientRect().bottom;
      if (space < 65)
        add('Save confirmation covers footer controls', links, Math.round(space) + 'px free');
    }
    const inner = (element) => {
      const { paddingLeft, paddingRight } = style(element);
      const box = element.getBoundingClientRect();
      return [box.left + parseFloat(paddingLeft), box.right - parseFloat(paddingRight)];
    };
    const [left, right] = inner(home.querySelector('.a-main'));
    for (const part of home.querySelectorAll(':scope > .ta-brand, :scope > footer')) {
      const [from, to] = inner(part);
      if (Math.abs(from - left) > 1 || Math.abs(to - right) > 1)
        add('Not on the edges of the page', part, `${Math.round(from)} beside ${Math.round(left)}`);
    }
    // Cards fill their block: every row ends at the right edge, with no hole in it.
    for (const block of home.querySelectorAll('.posters')) {
      const cards = [...block.children].map((card) => card.getBoundingClientRect());
      const area = block.getBoundingClientRect();
      const gap = parseFloat(style(block).columnGap) || 0;
      const filled = cards.reduce((sum, card) => sum + (card.width + gap) * (card.height + gap), 0);
      if (Math.abs(filled - (area.width + gap) * (area.height + gap)) > area.width)
        add('A hole between the cards', block, `${cards.length} cards`);
    }
  }

  // The first thing to open is in full view, however small the window. A picture gives way to it.
  const firstCard = home?.querySelector('.a-main .t-card');
  if (firstCard && !end && !scrollY) {
    const over = Math.round(firstCard.getBoundingClientRect().bottom - height);
    if (over > 0 && firstCard.offsetHeight < height * 0.6)
      add('The first card is out of view', firstCard, `${over} pixels below the window`);
  }

  // The browser draws these in its own style, which is another one in each browser.
  for (const one of scope.querySelectorAll(
    'select, input:is([type=date], [type=time], [type=datetime-local], [type=month], [type=week], [type=color], [type=number])',
  ))
    if (one.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      problems.push({
        rule: 'A control of the browser, not ours',
        text: one.getAttribute('aria-label') ?? one.closest('label')?.innerText ?? one.name,
        detail: `Use the one of @tupa/controls instead of <${one.tagName.toLowerCase()}>`,
      });

  // An elastic edge pulls words, cards and pictures apart.
  for (const one of [document.documentElement, ...scope.querySelectorAll('*')]) {
    const { overflowX, overflowY, overscrollBehaviorX, overscrollBehaviorY } = style(one);
    const isPage = one === document.documentElement;
    const moves = (overflow, size, room) =>
      size > room + 1 && (isPage || /auto|scroll/.test(overflow));
    if (
      (moves(overflowY, one.scrollHeight, one.clientHeight) && overscrollBehaviorY !== 'none') ||
      (!isPage &&
        moves(overflowX, one.scrollWidth, one.clientWidth) &&
        overscrollBehaviorX !== 'none')
    )
      add('Bounces at its edge', one, 'Set overscroll-behavior: none');
  }

  // One screen says a thing once. Of the headings only the innermost words count.
  const said = new Map();
  for (const one of scope.querySelectorAll('h1:not(.a-unseen), h2, h3')) {
    const text = one.innerText.trim().toLowerCase();
    if (!text || !words.some(({ element }) => one.contains(element))) continue;
    if (said.has(text)) add('The same title twice', one, '');
    said.set(text, one);
  }

  // A picture in grains needs air. Its grains fly a little beyond its place.
  for (const picture of scope.querySelectorAll('[data-scene]')) {
    const box = picture.getBoundingClientRect();
    if (!box.height) continue;
    for (const { element, boxes, up } of words) {
      if (picture.contains(element) || pinned(up)) continue;
      const near = boxes.find(
        (word) =>
          word.right > box.left &&
          word.left < box.right &&
          word.bottom <= box.top + 4 &&
          box.top - word.bottom < 20,
      );
      if (near) add('Too close to the picture', element, 'Leave 20 pixels or more');
    }
  }

  if (!end) return problems;

  // At the end of the page everything in view can be read.
  for (const { element, boxes, up } of words) {
    if (pinned(up)) continue;
    for (const box of boxes) {
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      // What lies under the toolbar comes out again on the way up.
      if (x < 0 || y < height / 2 || x > width || y > height) continue;
      const over = document.elementFromPoint(x, y);
      if (!over || over.contains(element) || element.contains(over)) continue;
      const cover = pinned(parents(over));
      if (cover && !cover.contains(element)) {
        const { scrollY, innerHeight } = window;
        const left = document.documentElement.scrollHeight - scrollY - innerHeight;
        const by = `${over.tagName.toLowerCase()}.${over.getAttribute('class') ?? ''}`;
        add(
          'Hidden under what floats, at the end of the page',
          element,
          `By ${by} at ${Math.round(x)}, ${Math.round(y)}, with ${Math.round(left)} pixels left to scroll`,
        );
        break;
      }
    }
  }
  // Two texts on each other. The line of a very large number is much taller than its digits.
  const inkOf = (box) => {
    const { left, right, top, bottom, height } = box;
    const air = height > 80 ? height * 0.2 : 0;
    return { left, right, top: top + air, bottom: bottom - air, height: height - 2 * air };
  };
  const flat = words.filter(({ up }) => !pinned(up));
  for (let i = 0; i < flat.length; i++)
    for (let j = i + 1; j < flat.length; j++) {
      const overlaps = flat[i].boxes.map(inkOf).some((a) =>
        flat[j].boxes.map(inkOf).some((b) => {
          const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          return across > 4 && down > Math.min(a.height, b.height) * 0.5;
        }),
      );
      if (overlaps)
        add('Lies on other words', flat[j].element, `“${flat[i].node.data.trim().slice(0, 40)}”`);
    }
  return problems;
}

/** Every text that can be seen now, with its color and place. */
export function readableText() {
  const scope = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const result = [];
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    // Emoji bring their own colors.
    if (!/[\p{L}\p{N}]/u.test(node.data) || /^(SCRIPT|STYLE)$/.test(element.tagName)) continue;
    if (element.closest('svg, :disabled, [inert], [aria-hidden="true"], [aria-disabled="true"]'))
      continue;
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getClientRects()[0];
    if (!box || box.width < 3 || box.height < 3) continue;
    const own = getComputedStyle(element);
    // The lens of a choice shows the words below it once more, in the picture that is measured.
    if (element.closest('.t-segmented [aria-checked="true"]')) continue;
    // A button that fills while it is held draws its words itself.
    if (own.backgroundClip === 'text' || own.webkitTextFillColor === 'rgba(0, 0, 0, 0)') continue;
    // What scrolls fades out at the edges, under the toolbar and behind the plus.
    let isAtEdge = false;
    for (let at = element; at; at = at.parentElement) {
      const { position, overflowY } = getComputedStyle(at);
      const isPage = at === document.documentElement;
      if (!isPage && /fixed|sticky/.test(position) && at.tagName !== 'DIALOG') break;
      if (!isPage && !/auto|scroll/.test(overflowY)) continue;
      const edge = isPage ? { top: 0, bottom: innerHeight } : at.getBoundingClientRect();
      const [above, below] = isPage ? [90, 150] : [40, 90];
      isAtEdge = box.y < edge.top + above || box.bottom > edge.bottom - below;
      break;
    }
    if (isAtEdge) continue;
    // Something else covers it, or it is outside of the view.
    const isSeen = [0.05, 0.5, 0.95].every((part) => {
      const top = document.elementFromPoint(box.x + box.width * part, box.y + box.height / 2);
      return (
        top &&
        (top.contains(element) || element.contains(top) || top.parentElement.contains(element))
      );
    });
    if (!isSeen) continue;
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = own.color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    let alpha = a / 255;
    for (let at = element; at; at = at.parentElement) alpha *= Number(getComputedStyle(at).opacity);
    result.push({
      text: node.data.trim().replaceAll(/\s+/g, ' ').slice(0, 60),
      color: [r, g, b],
      alpha,
      box: {
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      },
    });
  }
  return result;
}
