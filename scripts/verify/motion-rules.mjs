/**
 * Runs in the page before the app. Between `start` and `stop` it notes in every frame where the parts of
 * the page stand, and says which of them went to their new place in one step instead of gliding, and
 * which empty page came and went.
 */
export function watchMotion() {
  const parts =
    'dialog, .t-sheet, .t-card, section, fieldset, form, footer, ul, ol, li, h1, h2, h3, p, button, a[href], .t-field';
  /** A field for a longer text is as tall as its words at any moment, also while someone types. */
  const surfaces = '.t-sheet, .t-card, .t-field:not(.t-multiline), button';
  /** Less than this is a line that wraps or a border, which nobody sees as a jump. */
  const FAR = 24;
  let running = false;
  let frames = [];

  const look = () => {
    const places = new Map();
    for (const one of document.querySelectorAll(parts)) {
      if (!one.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      // Signs lie on the ground of a map and go wherever it goes.
      if (one.closest('.a-map-signs')) continue;
      // Words that someone is writing are at their new place at once, as on every sheet: a line turns
      // into a list or a fold under the cursor, and a glide would only hold up the next letter.
      if (one.closest('[contenteditable="true"]')) continue;
      const { top, bottom, left, right, height, width } = one.getBoundingClientRect();
      const isSeen = bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
      const isCut = bottom >= innerHeight;
      if (width) places.set(one, { top, left, height, isSeen, isCut });
    }
    return {
      at: performance.now(),
      scroll: [
        scrollY,
        ...[...document.querySelectorAll('dialog *, [popover], [popover] *')].map(
          (one) => one.scrollTop,
        ),
        // A row of buttons that goes on past the edge of a phone.
        ...[...document.querySelectorAll('[role=group]')].map((one) => one.scrollLeft),
      ]
        .filter(Boolean)
        .join(),
      // The browser then moves pictures of the page, and the page itself is already where it will be.
      pictured: document.documentElement.matches(':active-view-transition'),
      places,
      empty: document.querySelector('.a-empty'),
    };
  };
  const next = () => {
    // What comes later than this has nothing to do with the touch.
    if (!running || performance.now() - frames[0].at > 3000) return;
    frames.push(look());
    requestAnimationFrame(next);
  };

  window.tupaMotion = {
    start() {
      frames = [look()];
      running = true;
      requestAnimationFrame(next);
    },
    stop() {
      running = false;
      // A page that says that something is not there, and then goes away by itself, was never meant
      // to be read: it came because the thing was deleted before its page was left.
      const isEmpty = (frame) => frame.empty?.isConnected === false && frame.empty;
      const flash = !frames[0].empty && frames.map(isEmpty).find(Boolean);
      if (flash) return [`shows “${flash.querySelector('h2')?.textContent ?? ''}” for a moment`];
      /** One is enough to find the place. The others follow from it. */
      let worst;
      for (let at = 1; at < frames.length; at++) {
        const [from, to] = [frames[at - 1], frames[at]];
        if (from.pictured || to.pictured || from.scroll !== to.scroll) continue;
        // Around a long frame of a busy computer, a glide looks like a jump as well.
        if ([at - 1, at, at + 1].some((i) => frames[i]?.at - frames[i - 1]?.at > 50)) continue;
        for (const [one, before] of from.places) {
          const after = to.places.get(one);
          // Nobody sees what happens outside of the window.
          if (!after || !(before.isSeen && after.isSeen)) continue;
          // The height of a part without a surface shows only in what stands below it.
          for (const side of [...(one.matches(surfaces) ? ['height'] : []), 'top', 'left']) {
            const step = after[side] - before[side];
            if (Math.abs(step) < FAR) continue;
            // Its lower edge is below the window all the time. What moves inside it counts by itself.
            if (side === 'height' && before.isCut && after.isCut) continue;
            // A part that jumps stands still before and after. One that glides is on its way.
            const rests = (value, first, way) => {
              let i = first;
              for (; Math.abs(frames[i]?.at - frames[first].at) < 90; i += way) {
                const place = frames[i].places.get(one);
                if (!place || Math.abs(place[side] - value) > 1) return false;
                // Nobody knows whether it stood still while the computer drew nothing.
                if (Math.abs(frames[i + way]?.at - frames[i].at) > 50) return false;
              }
              // When the frames end too early, it may just have begun to glide.
              return way < 0 || !!frames[i];
            };
            if (!rests(before[side], at - 1, -1) || !rests(after[side], at, 1)) continue;
            if (!worst || Math.abs(step) > Math.abs(worst.step)) worst = { one, side, step, at };
          }
        }
      }
      if (!worst) return [];
      const { one, side, step, at } = worst;
      const text = (one.getAttribute('aria-label') ?? one.innerText).replace(/\s+/g, ' ').trim();
      const way = { height: ['shorter', 'taller'], top: ['up', 'down'], left: ['left', 'right'] };
      const by = `${Math.abs(Math.round(step))} pixels ${way[side][Number(step > 0)]}`;
      /** The time and the place in the frames around it, for a finding that no one can repeat. */
      const path = frames
        .slice(Math.max(0, at - 5), at + 6)
        .map((frame) => `${Math.round(frame.at)} ms ${Math.round(frame.places.get(one)?.[side])}`)
        .join(', ');
      return [
        `jumps ${by} at once, “${text.slice(0, 50)}” (${one.tagName.toLowerCase()}.${one.className}): ${path}`,
      ];
    },
  };
}
