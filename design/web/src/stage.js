import { tokens } from '../../tokens/generated/tokens.js';
import { Glass } from './glass.js';
import { grow, isDark, materials, setDark } from './materials.js';
import { calm, clamp, onSpringStart, Spring, stepSprings } from './motion.js';

/*
 * The stage owns the frame loop. Controls register functions that describe their glass for the
 * current frame. The loop runs only while a spring, an animation or the pointer needs it.
 */
const root = document.documentElement;
const frameCallbacks = [];
const drawings = { page: [], sheet: [] };
const lenses = { page: [], dock: [], sheet: [] };
const menus = [];
const sheets = [];
let dock;
let main;
let elements = { panels: [], bars: [], controls: [], chips: [] };

const pointer = { x: innerWidth * 0.3, y: 100 };
let request = 0;
let inFrame = false;
let awakeUntil = 0;
let last = 0;
let time = 8;
let drift = 0;
let lastUse = performance.now();
let lastScroll = -1;
let slow = 0;
let fast = 0;
let backdrop = 'mist';

export const wake = (ms = 120) => {
  awakeUntil = Math.max(awakeUntil, performance.now() + ms);
  // A wake inside a frame must not queue a second frame: the loop would double every time.
  if (!request && !inFrame) {
    last = performance.now();
    request = requestAnimationFrame(frame);
  }
};
onSpringStart(() => wake());

const used = () => {
  lastUse = performance.now();
  wake(650);
};

export const now = () => time;
export const onFrame = (callback) => frameCallbacks.push(callback);
/** Registers glass drawn under the text. `layer` is "page" or "sheet". */
export const draw = (layer, callback) => drawings[layer].push(callback);
/** Registers glass drawn over the text, which it refracts. `layer` is "page", "dock" or "sheet". */
export const drawLens = (layer, callback) => lenses[layer].push(callback);
export const addMenu = (menu) => menus.push(menu);
export const addSheet = (sheet) => sheets.push(sheet);
export const setDock = (value) => {
  dock = value;
};
/** Which layer an element belongs to. */
export const layerOf = (element) => (element.closest('dialog') ? 'sheet' : 'page');

const radii = new WeakMap();
const radiusOf = (element) => {
  let radius = radii.get(element);
  if (radius == null) {
    radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
    radii.set(element, radius);
  }
  return radius;
};
/** An element as a glass shape: left, top, width, height, corner radius. */
export const shapeOf = (element) => {
  const r = element.getBoundingClientRect();
  return [r.left, r.top, r.width, r.height, radiusOf(element)];
};
export const isVisible = (shape) =>
  shape[1] + shape[3] > -Glass.OV && shape[1] < innerHeight + Glass.OV;

const presses = new WeakMap();
/** Press state of a button: `press` grows the shape, `glow` follows the pointer. */
export const pressOf = (element) => {
  let state = presses.get(element);
  if (!state) {
    state = { press: new Spring(0, 'lift'), glow: new Spring(0, 'morph') };
    presses.set(element, state);
  }
  return state;
};

const buttonGlass = (element, kind) => {
  const shape = shapeOf(element);
  if (!isVisible(shape)) return null;
  const state = presses.get(element);
  return {
    ...materials[kind](),
    s: [grow(shape, state ? state.press.x * 3.5 : 0)],
    glow: state ? clamp(state.glow.x) * 0.3 : 0,
    op: element.disabled ? 0.55 : 1,
  };
};

const controlGlass = (element) => {
  const kind = element.dataset.glass;
  if (kind === 'ghost') {
    const state = presses.get(element);
    if (!state || state.glow.x < 0.02) return null;
    const item = buttonGlass(element, 'button');
    return item && { ...item, op: clamp(state.glow.x) };
  }
  if (kind === 'button' || kind === 'primary') return buttonGlass(element, kind);
  const shape = shapeOf(element);
  return isVisible(shape) ? { ...materials[kind](), s: [shape] } : null;
};

const collect = (callbacks) => callbacks.flatMap((callback) => callback() || []).filter(Boolean);

const describe = (rippling) => {
  const angle = -2.16 + (pointer.x / innerWidth - 0.5) * 0.9;
  const menu = menus.find((item) => item.isLive());
  const menuGlass = menus.map((item) => item.glass()).filter((items) => items.length)[0] || [];
  const sheet = sheets.find((item) => item.element.open);
  return {
    t: time,
    dark: isDark(),
    scroll: scrollY,
    px: pointer.x,
    py: pointer.y,
    lx: Math.cos(angle),
    ly: Math.sin(angle),
    backDirty: drift > 0 || rippling || scrollY !== lastScroll,
    main,
    dockRoot: dock?.root,
    panels: [
      ...elements.panels.map((element) => ({ ...materials.panel(), s: [shapeOf(element)] })),
      ...elements.bars.map((element) => ({ ...materials.bar(), s: [shapeOf(element)] })),
    ].filter((item) => isVisible(item.s[0])),
    controls: [
      ...elements.controls.map(controlGlass),
      ...elements.chips.map((chip) =>
        buttonGlass(chip, chip.getAttribute('aria-pressed') === 'true' ? 'primary' : 'button'),
      ),
      ...collect(drawings.page),
    ].filter(Boolean),
    lenses: collect(lenses.page).filter((item) => isVisible(item.s[0])),
    menus: menuGlass,
    menuHl: menu ? menu.highlight() : [],
    menuRoot: menu?.root,
    dock: dock ? [dock.glass()] : [],
    dockLens: collect(lenses.dock),
    scrim: sheet ? sheet.scrim() : 0,
    sheet: sheet ? [sheet.glass()] : [],
    sheetCtl: sheet
      ? [
          ...[...sheet.element.querySelectorAll('[data-glass]')].map(controlGlass),
          ...collect(drawings.sheet),
        ].filter((item) => item && item.s[0][2] > 0)
      : [],
    sheetLens: sheet ? collect(lenses.sheet) : [],
  };
};

/** Lowers the canvas resolution when most animated frames miss their slot. */
const watchSpeed = (elapsed) => {
  if (elapsed > 30 && elapsed < 400) slow++;
  else fast++;
  if (slow + fast > 50) {
    if (slow > fast) Glass.lower();
    slow = fast = 0;
  }
};

function frame(timestamp) {
  request = 0;
  if (document.hidden) return;
  inFrame = true;
  const elapsed = timestamp - last;
  const dt = clamp(elapsed / 1000, 0.001, 0.1);
  last = timestamp;
  const moving = stepSprings(dt);
  const drifting = !calm && timestamp - lastUse < 4500 && scrollY < innerHeight * 3;
  drift = calm ? 0 : drift + ((drifting ? 1 : 0) - drift) * Math.min(1, dt * 1.4);
  if (drift < 0.02) drift = 0;
  time += dt * drift * 0.55;
  const rippling = Glass.tick(dt);
  setDark(prefersDark());
  for (const callback of frameCallbacks) callback(dt);
  const animating = document.getAnimations().some((animation) => animation.playState === 'running');
  if (Glass.ok) {
    Glass.render(describe(rippling));
    lastScroll = scrollY;
  } else {
    // Without WebGL these two still position their elements.
    dock?.glass();
    for (const menu of menus) menu.glass();
  }
  if (moving || rippling) watchSpeed(elapsed);
  inFrame = false;
  if (moving || rippling || animating || drift > 0 || performance.now() < awakeUntil) {
    request = requestAnimationFrame(frame);
  }
}

export const prefersDark = () => {
  const chosen = root.style.colorScheme || root.dataset.theme;
  return chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
};

/** Shows one of the backdrops from tokens.json. */
export const setBackdrop = (name) => {
  backdrop = name;
  delete root.dataset.photo;
  if (Glass.ok) Glass.palette(tokens.backdrop[name][prefersDark() ? 'dark' : 'light']);
  wake();
};

/** Shows a canvas or bitmap behind the page. */
export const setPhoto = (image) => {
  backdrop = '';
  root.dataset.photo = '';
  if (Glass.ok) Glass.photo(image);
  wake();
};

/** Finds the elements marked with data-glass again. Call it after adding or removing some. */
export const refresh = () => {
  const all = [...main.querySelectorAll('[data-glass]')];
  const kindOf = (element) => element.dataset.glass;
  elements = {
    panels: all.filter((element) => kindOf(element) === 'panel'),
    bars: all.filter((element) => kindOf(element) === 'bar'),
    controls: all.filter((element) =>
      ['button', 'primary', 'ghost', 'field', 'track'].includes(kindOf(element)),
    ),
    chips: [...main.querySelectorAll('.t-chip')],
  };
  wake();
};

const listen = () => {
  addEventListener(
    'pointerdown',
    (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      used();
      const button = event.target.closest?.('.t-button,.t-chip');
      if (button && !button.disabled) {
        const { press, glow } = pressOf(button);
        press.to(1);
        glow.to(1, 'lead');
        const release = () => {
          press.to(0);
          glow.to(0, 'morph');
          removeEventListener('pointerup', release);
          removeEventListener('pointercancel', release);
        };
        addEventListener('pointerup', release);
        addEventListener('pointercancel', release);
      }
      const onBackdrop = !event.target.closest?.(
        'button,input,label,.t-card,.t-segmented,.t-dock,dialog',
      );
      if (onBackdrop && !calm) {
        Glass.ripple(event.clientX, event.clientY + scrollY);
        wake(1700);
      }
    },
    true,
  );
  addEventListener(
    'pointermove',
    (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (event.pointerType === 'mouse') wake(80);
    },
    { passive: true },
  );
  for (const type of ['click', 'keydown', 'keyup', 'input', 'focusin', 'focusout']) {
    addEventListener(type, used, true);
  }
  addEventListener(
    'scroll',
    () => {
      lastUse = performance.now();
      wake(160);
    },
    { passive: true },
  );
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    wake();
  });
};

/** Starts the renderer. `mainElement` holds the page content that glass can refract. */
export const startStage = (mainElement) => {
  main = mainElement;
  listen();
  const under = document.createElement('div');
  under.className = 't-glass-under';
  under.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  canvas.className = 't-canvas';
  under.append(canvas);
  document.body.prepend(under);
  if (Glass.init(canvas)) {
    root.classList.add('t-gl');
    const over = document.createElement('div');
    over.className = 't-glass-over';
    over.setAttribute('aria-hidden', 'true');
    over.append(Glass.top1);
    Glass.top2.className = 't-glass-top';
    Glass.top2.setAttribute('aria-hidden', 'true');
    document.body.append(over, Glass.top2);
  }
  const applyScheme = () => {
    setDark(prefersDark());
    if (Glass.ok) {
      if (backdrop) setBackdrop(backdrop);
      Glass.size();
    }
    wake(300);
  };
  applyScheme();
  new MutationObserver(applyScheme).observe(root, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', applyScheme);
  new ResizeObserver(() => {
    if (Glass.ok) Glass.size();
    wake(300);
  }).observe(root);
  refresh();
  // Font files load as their characters appear, so redraw after each one.
  document.fonts.addEventListener('loadingdone', () => wake(400));
  wake(900);
  return {
    /** Forces light or dark mode. */
    setScheme(value) {
      root.style.colorScheme = value;
      applyScheme();
    },
  };
};
