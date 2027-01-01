// Runs before the page is shown. From one page of the website to the next, someone walks through a lit
// door: it stands up in the page they leave, and opens until the new page is all around them. Home is
// the way back out, so there the old page steps back and shrinks into the door. See src/door.css. Until the new page
// has drawn its navigation the old one stays, and the logo starts where it was.
(() => {
  const html = document.documentElement;
  // The home page starts at night. Below its first screen it is day, so it has to start like that.
  if (html.hasAttribute('data-dusk')) {
    const [{ type } = {}] = performance.getEntriesByType('navigation');
    const again = type === 'reload' || type === 'back_forward';
    const kept = again ? sessionStorage.getItem('below') : null;
    const isPart = ['#what', '#home', '#agents', '#apps', '#start'].includes(location.hash);
    if (kept === null ? isPart : kept !== '0') {
      html.dataset.below = kept ?? '';
      html.dataset.inside = '';
      html.dataset.theme = 'light';
      delete html.dataset.dusk;
    }
    addEventListener('pagehide', () => {
      const isDay = !html.hasAttribute('data-dusk');
      sessionStorage.setItem('below', isDay ? String(Math.round(scrollY)) : '0');
    });
  }

  // For some seconds after a release, a page can be there before its files. Then it stands bare, so it
  // loads again a few times. A file that never comes, for example one that a browser blocks, ends that.
  let isBare = false;
  const onFail = ({ target }) => {
    const file = target?.src || target?.href;
    const again = Number(sessionStorage.getItem('again'));
    if (isBare || !/^(LINK|SCRIPT)$/.test(target?.tagName) || !file?.includes('/assets/')) return;
    isBare = true;
    if (again >= 5 || !navigator.onLine) return;
    sessionStorage.setItem('again', String(again + 1));
    setTimeout(() => location.reload(), 700 * (again + 1));
  };
  addEventListener('error', onFail, true);
  addEventListener('load', () => {
    removeEventListener('error', onFail, true);
    if (!isBare) sessionStorage.removeItem('again');
  });

  /** How long the door takes to stand up, in milliseconds. It never opens before. */
  const STANDS = 180;
  /** An arch: `x` is its middle, `y` the ground, `r` half its width, `s` the height of its straight sides. */
  const arch = ({ x, y, r, s }) =>
    `M${x - r} ${y}V${y - s}A${r} ${r} 0 0 1 ${x + r} ${y - s}V${y}Z`;
  const wider = ({ x, y, r, s }, by) => ({ x, y, r: r + by, s });

  /** Where the door of this change stands, and how it grows. The styles only play it. */
  const setDoor = (way, kept) => {
    const width = innerWidth;
    const height = innerHeight;
    // The home page has doors of its own: the one of its first screen, and the small one it loads with.
    const wait = way === 'out' && document.querySelector('.wait [data-door]');
    const r = Math.min(74, width * 0.13);
    let door = kept ?? { x: width / 2, y: height + 2, r, s: r * 1.35 };
    if (wait && !html.hasAttribute('data-drawn') && !('below' in html.dataset)) {
      const box = wait.getBoundingClientRect();
      if (box.width)
        door = {
          x: box.x + box.width / 2,
          y: box.bottom,
          r: box.width / 2,
          s: box.height - box.width / 2,
        };
    }
    // So wide and high that no corner of the window is outside.
    const far = Math.max(door.x, width - door.x);
    const all = { x: door.x, y: height * 1.1, r: far * 1.15, s: height * 1.1 - far * 0.55 };
    const none = { ...door, r: 0, s: 0 };
    const frame = `M0 0H${width}V${height}H0Z`;
    const path = (shape, around = '') => `path(evenodd, "${around}${arch(shape)}")`;
    const rim = Math.max(3, door.r * 0.07);
    const set = (name, value) => html.style.setProperty(`--door-${name}`, value);
    set('at', `${door.x}px ${door.y - door.s / 2}px`);
    set('none', path(none, frame));
    set('small', path(wider(door, rim), frame));
    set('large', path(wider(all, rim * 2), frame));
    set('inner', path(door));
    set('outer', path(all));
    html.dataset.door = way;
  };

  let stands = 0;
  let isWaiting = false;
  const arrive = () => {
    // By now the home page may be drawn, and its small door gone.
    if (isWaiting && html.dataset.door === 'out') setDoor('out');
    isWaiting = false;
    delete html.dataset.awaits;
    delete html.dataset.logo;
  };
  addEventListener('pageswap', () => {
    sessionStorage.setItem('logo', html.hasAttribute('data-inside') ? 'inside' : 'corner');
    sessionStorage.setItem('from', location.href);
  });
  addEventListener('pagereveal', ({ viewTransition }) => {
    if (!viewTransition) return;
    const { from, entry, navigationType } = window.navigation?.activation ?? {};
    const place = (url) => new URL(url).pathname.replace(/(\/index)?(\.html)?$/, '');
    const here = place(location.href);
    // Not every browser says where someone comes from.
    const there = place(from?.url ?? sessionStorage.getItem('from') ?? location.href);
    const depth = (path) => path.split('/').filter(Boolean).length;
    const further = depth(here) - depth(there);
    html.dataset.awaits = further > 0 ? 'forward' : further < 0 ? 'back' : 'none';
    html.dataset.logo = sessionStorage.getItem('logo') ?? '';
    // From page to page of the docs only the words change. That is one room.
    const isRoom = [here, there].every((path) => /\/docs(\/|$)/.test(path));
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (here !== there && !isRoom && !isCalm) {
      const isBack = navigationType === 'traverse' && entry.index < from.index;
      const kept = JSON.parse(sessionStorage.getItem('door') ?? 'null');
      setDoor(further < 0 || (!further && isBack) ? 'out' : 'in', kept);
      void viewTransition.finished.finally(() => delete html.dataset.door);
    }
    sessionStorage.removeItem('door');
    stands = performance.now() + (html.dataset.door ? STANDS : 0);
    isWaiting = true;
    // A page from the memory of the browser is ready. For any other, this is the longest.
    if (html.hasAttribute('data-arrived')) dispatchEvent(new Event('arrive'));
    else setTimeout(() => dispatchEvent(new Event('arrive')), 1400);
  });
  addEventListener('arrive', () => {
    if (isWaiting) setTimeout(arrive, Math.max(0, stands - performance.now()));
    else arrive();
  });
})();
