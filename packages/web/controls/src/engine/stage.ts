import { tokens } from '../../../../shared/design/tokens/generated/tokens';
import { type Canvases, type Frame, Glass, type PhotoShade, type Scene } from './glass';
import {
  coverOf,
  type GlassItem,
  grow,
  isDark,
  type Material,
  materials,
  rgb,
  setDark,
  setOnPhoto,
  type Shape,
} from './materials';
import { clamp, onSpringStart, Spring, stepSprings } from './motion';
import { followMotion, isAnyMoving } from './moving';
import { pageChanged, placePages } from './pages';

/*
 * The stage owns the frame loop. Controls register functions that describe their glass for the
 * current frame. The loop runs only while a spring, an animation or the pointer needs it. There is
 * one stage per document. Nothing here touches the DOM until it starts, so the server can load it.
 */

export type Scheme = 'light' | 'dark' | 'system';
/** Glass inside a modal sheet is drawn separately, on top of the page. */
export type Layer = 'page' | 'sheet';
export type GlassKind = 'panel' | 'bar' | 'button' | 'primary' | 'ghost' | 'field' | 'track';
type Draw = () => GlassItem | null;
type Remove = () => void;

export interface MenuGlass {
  root: HTMLElement;
  isLive(): boolean;
  highlight(): GlassItem[];
  glass(): GlassItem[];
}
export interface SheetGlass {
  element: HTMLDialogElement;
  scrim(): number;
  glass(): GlassItem;
  /** The part that scrolls, and the canvas in it for the glass that scrolls along. */
  body: HTMLElement;
  holder: HTMLElement;
  canvas: HTMLCanvasElement;
}
export interface DockGlass {
  root: HTMLElement;
  glass(): GlassItem;
}

const elements = new Map<HTMLElement, { kind: GlassKind; layer: Layer | 'dock' }>();
const frameCallbacks = new Set<(dt: number) => void>();
interface Drawing {
  element: HTMLElement;
  layer: Layer | 'dock';
  callback: Draw;
}
const drawings = new Set<Drawing>();
const lenses = new Set<Drawing>();
const menus = new Set<MenuGlass>();
const sheets = new Set<SheetGlass>();
let dock: DockGlass | undefined;
let main: HTMLElement | undefined;
const scenes = new Set<{ element: HTMLElement; scene: Scene; isLive: () => boolean }>();

const pointer = { x: 0, y: 100 };
/** Follows the pointer from side to side. The light on the glass comes from there. */
let light = 0;
let near = false;
let request = 0;
let inFrame = false;
/** Something asked for another frame while this one was made. On a slow device that takes longer than it asked for. */
let woken = false;
let busy = false;
let awakeUntil = 0;
let last = 0;
let time = 8;
let slow = 0;
let fast = 0;
let photo: HTMLCanvasElement | null = null;
let shade: PhotoShade | undefined;

export const wake = (ms = 120) => {
  if (!main) return;
  awakeUntil = Math.max(awakeUntil, performance.now() + ms);
  if (inFrame) woken = true;
  // A wake inside a frame must not queue a second frame: the loop would double every time.
  if (!request && !inFrame) {
    last = performance.now();
    request = requestAnimationFrame(frame);
  }
};
onSpringStart(() => wake());

const used = () => wake(650);

const register = <T>(set: Set<T>, value: T): Remove => {
  set.add(value);
  sorted = false;
  wake();
  return () => {
    set.delete(value);
    sorted = false;
    wake();
  };
};

export const now = () => time;
/** Whether the frame loop can run at all. Without it, let the browser play an animation. */
export const hasStage = () => Boolean(main);
export const onFrame = (callback: (dt: number) => void) => register(frameCallbacks, callback);
/** Registers glass drawn under the text of an element. */
export const draw = (element: HTMLElement, callback: Draw) =>
  register(drawings, { element, layer: layerOf(element), callback });
/** Registers glass drawn over the text of an element, which it refracts. */
export const drawLens = (element: HTMLElement, callback: Draw) =>
  register(lenses, { element, layer: layerOf(element), callback });
export const addMenu = (menu: MenuGlass) => register(menus, menu);
export const addSheet = (sheet: SheetGlass) => register(sheets, sheet);
export const setDock = (value: DockGlass): Remove => {
  dock = value;
  wake();
  return () => {
    if (dock === value) dock = undefined;
    wake();
  };
};
/**
 * Draws an app's own WebGL scene behind an element, over the backdrop. The loop runs while `isLive`
 * is true and the element is on the screen. A sticky element that fills the screen keeps the canvas
 * still with it.
 */
export const addScene = (element: HTMLElement, scene: Scene, isLive: () => boolean): Remove => {
  const remove = register(scenes, { element, scene, isLive });
  // Its programs take a moment, so get them ready while nobody waits. Safari has no idle callback.
  const warm = () => Glass.warm(scene);
  const timer = setTimeout(() => {
    if ('requestIdleCallback' in window) requestIdleCallback(warm);
    else warm();
  }, 1200);
  return () => {
    clearTimeout(timer);
    remove();
  };
};
const visibleScenes = () =>
  [...scenes].flatMap((item) => {
    const box = item.element.getBoundingClientRect();
    if (box.bottom <= 0 || box.top >= innerHeight) return [];
    // Most of the screen is enough: on a phone it grows while the bars of the browser slide away.
    const pinned = Math.abs(box.top) < 1 && box.height >= innerHeight * 0.8;
    return [
      { ...item, box, pinned: pinned && getComputedStyle(item.element).position === 'sticky' },
    ];
  });
/** Which layer an element belongs to. */
const layerOf = (element: Element): Layer | 'dock' => {
  if (element.closest('dialog')) return 'sheet';
  return element.closest('.t-dock') ? 'dock' : 'page';
};
/** Draws glass behind an element for as long as it is registered. */
export const addGlass = (element: HTMLElement, kind: GlassKind): Remove => {
  const entry = { kind, layer: layerOf(element) };
  elements.set(element, entry);
  sorted = false;
  wake();
  return () => {
    if (elements.get(element) === entry) elements.delete(element);
    sorted = false;
    wake();
  };
};

let radii = new WeakMap<Element, number>();
const radiusOf = (element: Element) => {
  let radius = radii.get(element);
  if (radius == null) {
    radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
    radii.set(element, radius);
  }
  return radius;
};
/** An element as a glass shape. */
export const shapeOf = (element: Element): Shape => {
  const r = element.getBoundingClientRect();
  return [r.left, r.top, r.width, r.height, radiusOf(element)];
};
export const isVisible = (shape: Shape) =>
  shape[1] + shape[3] > -Glass.OV && shape[1] < innerHeight + Glass.OV;

const presses = new WeakMap<Element, { press: Spring; glow: Spring }>();
/** Press state of a button: `press` grows the shape, `glow` follows the pointer. */
export const pressOf = (element: Element) => {
  let state = presses.get(element);
  if (!state) {
    state = { press: new Spring(0, 'lift'), glow: new Spring(0, 'morph') };
    presses.set(element, state);
  }
  return state;
};

const buttonGlass = (element: HTMLElement, material: Material): GlassItem | null => {
  const shape = shapeOf(element);
  if (!isVisible(shape)) return null;
  const state = presses.get(element);
  return {
    ...material,
    s: [grow(shape, state ? state.press.x * 3.5 : 0)],
    glow: state ? clamp(state.glow.x) * 0.3 : 0,
    op: element.matches(':disabled') ? 0.55 : 1,
  };
};

/** Glass fades together with every element around it that has `data-fades`. */
const withFade = (element: HTMLElement, item: GlassItem | null): GlassItem | null => {
  let opacity = 1;
  let around = item && element.closest('[data-fades]');
  while (around) {
    opacity *= Number(getComputedStyle(around).opacity);
    around = around.parentElement?.closest('[data-fades]') ?? null;
  }
  if (!item || opacity === 1) return item;
  return opacity < 0.01 ? null : { ...item, op: (item.op ?? 1) * opacity };
};
const elementGlass = (element: HTMLElement, kind: GlassKind): GlassItem | null => {
  if (kind === 'ghost') {
    const state = presses.get(element);
    if (!state || state.glow.x < 0.02) return null;
    const item = buttonGlass(element, materials.button());
    return item && { ...item, op: clamp(state.glow.x) };
  }
  if (kind === 'button' || kind === 'primary') return buttonGlass(element, materials[kind]());
  const shape = shapeOf(element);
  return isVisible(shape) ? { ...materials[kind](), s: [shape] } : null;
};

const isItem = (item: GlassItem | null): item is GlassItem => item !== null;
/** The browser cuts off content that scrolls or grows into view, so its glass must be too. */
const cutOff = (element: HTMLElement, item: GlassItem | null): GlassItem | null => {
  const body = item && element.parentElement?.closest('.t-sheet-body,[data-grows]');
  // A sheet does it by itself, because this glass is on a canvas in the part that scrolls.
  if (!body || body.matches('.t-sheet-body')) return item;
  const [x, y, width, height, radius] = shapeOf(body);
  // A part without a surface of its own hides only what does not fit yet. The shadows of its cards go on
  // to the sides.
  const beside = body.matches('.t-grow') ? 60 : 0;
  return { ...item, clip: [x - beside, y, width + 2 * beside, height, radius] };
};
/** Whether an element belongs to `sheet` itself, not to one above or below it. */
const isIn = (element: Element, sheet: Element | undefined) =>
  !sheet || element.closest('dialog') === sheet;
const collect = (
  from: Set<Drawing>,
  layer: Drawing['layer'],
  sheet?: Element,
  wanted: (element: Element) => boolean = () => true,
) =>
  [...from]
    .filter((entry) => entry.layer === layer && isIn(entry.element, sheet) && wanted(entry.element))
    .map(({ element, callback }) => cutOff(element, callback()))
    .filter(isItem);
const collectElements = (
  layer: Layer,
  wanted: (kind: GlassKind, element: Element) => boolean,
  sheet?: Element,
) =>
  [...elements]
    .filter(
      ([element, entry]) =>
        entry.layer === layer && wanted(entry.kind, element) && isIn(element, sheet),
    )
    .map(([element, { kind }]) => cutOff(element, withFade(element, elementGlass(element, kind))))
    .filter(isItem);

/**
 * A card that holds no other glass is drawn by the page itself. On a photo it costs nothing while the
 * page scrolls, and inside `data-still` it cannot fall behind a part that stays on the screen.
 */
let sorted = false;
const sortCards = () => {
  if (sorted) return;
  sorted = true;
  const others = [
    ...[...elements].filter(([, { kind }]) => kind !== 'panel' && kind !== 'ghost'),
    ...[...drawings, ...lenses].map((entry) => [entry.element] as const),
    ...[...menus].map((menu) => [menu.root] as const),
  ];
  for (const [card, { kind, layer }] of elements) {
    if (kind !== 'panel') continue;
    const plain =
      layer === 'page' &&
      Glass.ok &&
      (Boolean(photo) || card.closest('[data-still]') !== null) &&
      !others.some(([element]) => card.contains(element));
    card.toggleAttribute('data-plain', plain);
  }
};
const isPlain = (element: Element) => element.hasAttribute('data-plain');

const describe = (root: HTMLElement, scenes: ReturnType<typeof visibleScenes>): Frame => {
  const angle = -2.16 + (light / innerWidth - 0.5) * 0.9;
  const menu = [...menus].find((item) => item.isLive());
  const menuGlass = [...menus].map((item) => item.glass()).find((items) => items.length) ?? [];
  // A sheet can open another one, which then takes its place.
  const sheet = [...sheets].find(
    ({ element }) => element.open && !element.querySelector('dialog[open]'),
  );
  const hasSize = (item: GlassItem) => item.s[0]![2] > 0;
  /** The glass of the sheet, in the part that scrolls or around it. */
  const inSheet = (scrolls: boolean) => {
    if (!sheet) return { controls: [], lenses: [] };
    const here = (element: Element) => sheet.body.contains(element) === scrolls;
    return {
      controls: [
        // A card registers after what is in it, and has to lie below it.
        ...collectElements(
          'sheet',
          (kind, element) => kind === 'panel' && here(element),
          sheet.element,
        ),
        ...collectElements(
          'sheet',
          (kind, element) => kind !== 'panel' && here(element),
          sheet.element,
        ),
        ...collect(drawings, 'sheet', sheet.element, here),
      ].filter(hasSize),
      lenses: collect(lenses, 'sheet', sheet.element, here).filter(hasSize),
    };
  };
  const around = inSheet(false);
  return {
    scenes,
    dark: isDark(),
    scroll: scrollY,
    calm: scenes.length > 0 && performance.now() > awakeUntil && !busy,
    px: pointer.x,
    py: pointer.y,
    lx: Math.cos(angle),
    ly: Math.sin(angle),
    main: root,
    dockRoot: dock?.root.hasAttribute('data-native-labels') ? undefined : dock?.root,
    photo: Boolean(photo),
    plain: collectElements('page', (kind, element) => kind === 'panel' && isPlain(element)),
    panels: [
      ...collectElements('page', (kind, element) => kind === 'panel' && !isPlain(element)),
      ...collectElements('page', (kind) => kind === 'bar'),
    ],
    controls: [
      ...collectElements('page', (kind) => kind !== 'panel' && kind !== 'bar'),
      ...collect(drawings, 'page'),
    ],
    lenses: collect(lenses, 'page').filter((item) => isVisible(item.s[0]!)),
    menus: menuGlass,
    menuHl: menu ? menu.highlight() : [],
    menuRoot: menu?.root,
    dock: dock ? [dock.glass()] : [],
    dockLens: collect(lenses, 'dock'),
    scrim: sheet ? sheet.scrim() : 0,
    sheet: sheet ? [sheet.glass()] : [],
    sheetCtl: around.controls,
    sheetLens: around.lenses,
    sheetBody: sheet && {
      holder: sheet.holder,
      canvas: sheet.canvas,
      box: sheet.body.getBoundingClientRect(),
      scroll: sheet.body.scrollTop,
      ...inSheet(true),
    },
  };
};

/**
 * Whether an animation can move glass, or the text in it. One that never ends, such as a spinner or a
 * waiting sign, turns in its own place. One that follows a scroll position runs for as long as the page
 * is open, and scrolling draws by itself. Neither may keep the whole page drawing.
 */
export const movesGlass = ({ playState, effect, timeline }: Animation) =>
  playState === 'running' &&
  (!timeline || timeline === document.timeline) &&
  effect?.getComputedTiming().endTime !== Infinity &&
  // Pages that change are pictures, and the glass in them is already drawn.
  !(effect instanceof KeyframeEffect && effect.pseudoElement?.startsWith('::view-transition'));

/** Lowers the canvas resolution when the graphics chip misses most animated frames. */
const watchSpeed = (elapsed: number) => {
  if (elapsed > 30 && elapsed < 400 && Glass.behind) slow++;
  else fast++;
  if (slow + fast > 50) {
    // A new size empties the canvases, so another frame has to follow.
    if (slow > fast && Glass.lower()) awakeUntil = Math.max(awakeUntil, performance.now() + 50);
    slow = fast = 0;
  }
};

/** Whether a scene on the page moved in the last frame. */
let live = false;
function frame(timestamp: number) {
  request = 0;
  if (document.hidden || !main) return;
  inFrame = true;
  woken = false;
  sortCards();
  const elapsed = timestamp - last;
  const dt = clamp(elapsed / 1000, 0.001, 0.1);
  last = timestamp;
  const moving = stepSprings(dt);
  placePages();
  // The pointer can come back to the glass far from where it left, so the light glides there.
  light += (pointer.x - light) * (1 - Math.exp(-14 * dt));
  const lighting = Math.abs(pointer.x - light) > 1;
  time += dt * 0.55;
  setDark(prefersDark());
  for (const callback of frameCallbacks) callback(dt);
  // A new resolution empties the canvases, so change it before drawing and never after.
  if (moving || live) watchSpeed(elapsed);
  const animating = isAnyMoving(movesGlass);
  live = false;
  busy = moving || lighting || animating;
  if (Glass.ok) {
    const visible = visibleScenes();
    Glass.render(describe(main, visible));
    live = visible.some((item) => item.isLive());
    if (moving || live) Glass.measure();
  } else {
    // Without WebGL these two still position their elements.
    dock?.glass();
    for (const menu of menus) menu.glass();
  }
  inFrame = false;
  if (moving || lighting || animating || live || woken || performance.now() < awakeUntil) {
    request = requestAnimationFrame(frame);
  }
}

/** How far from its edge glass still shows the pointer, in pixels. */
const REACH = 96;
const reaches = (element: Element, x: number, y: number) => {
  const r = element.getBoundingClientRect();
  return x > r.left - REACH && x < r.right + REACH && y > r.top - REACH && y < r.bottom + REACH;
};
/** Glass far from the pointer looks the same after a move, so nothing has to be drawn. */
const isNearGlass = (x: number, y: number) =>
  Boolean(dock && reaches(dock.root, x, y)) ||
  [...menus].some((menu) => menu.isLive()) ||
  [...sheets].some((sheet) => sheet.element.open) ||
  [...elements.keys()].some((element) => reaches(element, x, y)) ||
  [...drawings, ...lenses].some(({ element }) => reaches(element, x, y));

/* Color scheme */
const schemeListeners = new Set<() => void>();
/** What the app asked for. It holds when something around the page writes its own `data-theme`. */
let asked: Scheme = 'system';
/** Whether the page stands on a photo. It is dark then, whatever the person has chosen. */
let night = typeof document !== 'undefined' && 'night' in document.documentElement.dataset;
export const prefersDark = () => {
  if (night) return true;
  const chosen = asked === 'system' ? document.documentElement.dataset.theme : asked;
  return chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
};
const applyScheme = () => {
  setDark(prefersDark());
  if (Glass.ok) {
    paintBehind();
  }
  for (const listener of schemeListeners) listener();
  wake(300);
};
/** The newest wish. A transition starts a moment later, and must not bring back an older one. */
let wanted: Scheme = 'system';
/** Uses light or dark mode for the whole page, or follows the system. */
export const setScheme = (value: Scheme) => {
  wanted = value;
  const root = document.documentElement;
  const before = prefersDark();
  const apply = () => {
    if (wanted !== value) return;
    asked = value;
    if (value === 'system') delete root.dataset.theme;
    else root.dataset.theme = value;
    applyScheme();
  };
  const system = matchMedia('(prefers-color-scheme:dark)').matches;
  const after = value === 'system' ? system : value === 'dark';
  // The first call only repeats what the page already shows.
  if (before === after || !document.startViewTransition) return apply();
  root.dataset.recolors = '';
  const change = document.startViewTransition(apply);
  change.ready.catch(() => {});
  void change.finished.finally(() => delete root.dataset.recolors);
};
const NIGHT_KEY = 'tupa:night';
/**
 * Runs in the head, before the first frame. A page that stood on a photo starts dark again after a
 * reload, although its photo is known only later.
 */
export const nightScript = `try{if(sessionStorage.getItem('${NIGHT_KEY}')===location.pathname)document.documentElement.dataset.night=''}catch(e){}`;
/** The page started dark, and its photo is still on the way. */
let dawning = night;
/** Makes the whole page dark for as long as it stands on a photo. */
export const setNight = (on: boolean) => {
  if (!on && dawning) return;
  dawning = false;
  try {
    if (on) sessionStorage.setItem(NIGHT_KEY, location.pathname);
    else sessionStorage.removeItem(NIGHT_KEY);
  } catch {
    // Without storage a reload starts in the light.
  }
  if (night === on) return;
  night = on;
  document.documentElement.toggleAttribute('data-night', on);
  applyScheme();
};
// The photo may be gone in the meantime.
if (dawning)
  setTimeout(() => {
    if (!dawning) return;
    dawning = false;
    setNight(false);
  }, 3000);
export const onSchemeChange = (listener: () => void): Remove => {
  schemeListeners.add(listener);
  const query = matchMedia('(prefers-color-scheme:dark)');
  query.addEventListener('change', listener);
  return () => {
    schemeListeners.delete(listener);
    query.removeEventListener('change', listener);
  };
};

/* What is behind the page */
/** A photo without words on it is only toned down in the dark. */
export const shadeOf = (words: PhotoShade | undefined): PhotoShade =>
  words ?? { from: -innerHeight, strength: prefersDark() ? 0.4 : 0 };
const paintBehind = () => {
  sorted = false;
  const strength = photo ? shadeOf(shade).strength : undefined;
  setOnPhoto(strength);
  document.documentElement.toggleAttribute('data-photo', Boolean(photo));
  if (strength !== undefined)
    document.documentElement.style.setProperty('--cover', coverOf(strength).toFixed(2));
  if (!Glass.ok) return;
  const { light, dark } = tokens.color.page;
  Glass.page(rgb(prefersDark() ? dark : light), rgb(dark));
  Glass.photo(photo, shadeOf(shade));
  wake(120);
};
/** Tells the glass which photo the page shows behind it. */
export const setPhoto = (image: typeof photo, words?: PhotoShade) => {
  photo = image;
  shade = words;
  paintBehind();
};

const listen = (root: HTMLElement, signal: AbortSignal) => {
  addEventListener(
    'pointerdown',
    (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      used();
      const target = event.target instanceof Element ? event.target : root;
      const button = target.closest('.t-button,.t-chip');
      if (button && !button.matches(':disabled')) {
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
    },
    { capture: true, signal },
  );
  addEventListener(
    'pointermove',
    (event) => {
      const { clientX: x, clientY: y, pointerType } = event;
      if (pointerType === 'mouse') {
        const wasNear = near;
        near = isNearGlass(x, y);
        // One more frame after it leaves, which removes its glow.
        if (!near && !wasNear) return;
        wake(80);
      }
      pointer.x = x;
      pointer.y = y;
    },
    { passive: true, signal },
  );
  for (const type of ['click', 'keydown', 'keyup', 'input', 'focusin', 'focusout']) {
    addEventListener(type, used, { capture: true, signal });
  }
  addEventListener(
    'scroll',
    () => {
      wake(160);
    },
    // Captured, because a scrolling element inside the page does not bubble its event.
    { passive: true, capture: true, signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      last = performance.now();
      wake();
    },
    { signal },
  );
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', applyScheme, { signal });
  // Font files load as their characters appear, so redraw after each one.
  document.fonts.addEventListener(
    'loadingdone',
    () => {
      Glass.fontsChanged();
      wake(400);
    },
    { signal },
  );
};

/** Starts the renderer. `root` holds the page content that glass can refract. */
export const startStage = (root: HTMLElement, canvases: Canvases): Remove => {
  main = root;
  const html = document.documentElement;
  const controller = new AbortController();
  light = pointer.x = innerWidth * 0.3;
  listen(root, controller.signal);
  followMotion(controller.signal, (element) => {
    if (element.getAnimations().some(movesGlass)) wake();
  });
  // The page is there before its glass: compiling that can take a new phone a second or more.
  const drawn = () => {
    html.classList.add('t-gl');
    Glass.size();
    applyScheme();
    wake(900);
  };
  if (Glass.init(canvases, drawn)) html.dataset.glassComing = '';
  applyScheme();
  const theme = new MutationObserver(applyScheme);
  theme.observe(html, { attributes: true, attributeFilter: ['data-theme'] });
  // Data can arrive without any input, and new text has to be painted into the glass.
  const content = new MutationObserver((changes) => {
    pageChanged(root, changes);
    wake(300);
  });
  content.observe(document.body, { childList: true, characterData: true, subtree: true });
  const onResize = () => {
    radii = new WeakMap();
    if (Glass.ok) Glass.size();
    wake(300);
    // A new size empties the canvases, so draw before the browser shows them.
    cancelAnimationFrame(request);
    frame(performance.now());
  };
  const resize = new ResizeObserver(onResize);
  resize.observe(html);
  // The page keeps its size when only the height of the window changes.
  addEventListener('resize', onResize, { signal: controller.signal });
  // A phone takes the context away from a page in the background, and gives it back later.
  canvases.under.addEventListener('webglcontextrestored', () => void Glass.init(canvases, drawn), {
    signal: controller.signal,
  });
  wake(900);
  return () => {
    controller.abort();
    theme.disconnect();
    content.disconnect();
    resize.disconnect();
    cancelAnimationFrame(request);
    request = 0;
    awakeUntil = 0;
    Glass.destroy();
    html.classList.remove('t-gl');
    delete html.dataset.glassComing;
    main = undefined;
  };
};
