import type { PhotoShade } from '@tupa/controls';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { photoAddress } from './credit';
import { isOwn, type AnyPhoto } from './own';

type Picture = HTMLCanvasElement;
interface Claim {
  photo: AnyPhoto;
}
interface Photos {
  claim: (claim: Claim) => () => void;
  /** Darkens the page for a photo that lies on it. */
  darken: () => () => void;
  /** Photos that could not be shown, for example without a connection. */
  missing: ReadonlySet<string>;
}
const Context = createContext<Photos | null>(null);
/** Apart from the rest, because it changes when the page does. */
const StageContext = createContext<{
  photo: Picture | null;
  shade: PhotoShade | undefined;
  night: boolean;
}>({
  photo: null,
  shade: undefined,
  night: false,
});

const isTall = () => innerWidth < innerHeight * 0.75;
const keyOf = (photo: AnyPhoto) => `${photo.id}/${isTall()}`;

/** Loads a picture as a canvas, which the glass over it can refract. */
async function load(photo: AnyPhoto) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  const size = Math.max(innerWidth, innerHeight * 1.2) * Math.min(devicePixelRatio, 2);
  // A few fixed sizes, so that turning a phone does not download the picture again.
  const width = [1200, 1800, 2600].find((width) => width >= size) ?? 2600;
  if (isOwn(photo)) image.src = await photo.read();
  else
    image.src = isTall()
      ? photoAddress(photo, 1200, 0.5)!
      : photoAddress(photo, width, photo.width < photo.height ? 1.6 : undefined)!;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  return canvas;
}

/** Relative luminance from 0 to 1, of the brightest tenth of the lower part of the picture. */
function brightness(picture: Picture) {
  const [width, height] = [24, 24];
  const small = document.createElement('canvas');
  [small.width, small.height] = [width, height];
  const context = small.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0, width, height);
  const { data } = context.getImageData(0, height / 4, width, (height * 3) / 4);
  const values = Array.from({ length: data.length / 4 }, (_, i) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, weight, channel) => {
      const c = data[i * 4 + channel]! / 255;
      return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0),
  ).sort((a, b) => a - b);
  return values[Math.floor(values.length * 0.9)]!;
}

/** Enough shade for quiet text to reach a contrast of 4.5 on this picture. */
export function shadeStrength(luminance: number) {
  // The muted text of the dark scheme has a luminance of 0.57, which allows 0.088 behind it.
  const bright = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
  const [from, allowed, page] = [bright(luminance), bright(0.088), 0.07];
  return Math.min(0.92, Math.max(0.5, (from - allowed) / Math.max(0.01, from - page)));
}

interface Shown {
  photo: AnyPhoto;
  picture: Picture;
  strength: number;
}
const loaded = new Map<string, Shown>();

const coming = new Map<string, Promise<Shown>>();
/** Loads the photo of a page that someone is about to open, or takes the one that is ready. */
function shownPhoto(photo: AnyPhoto) {
  const key = keyOf(photo);
  const known = loaded.get(key);
  if (known) return Promise.resolve(known);
  const running = coming.get(key);
  if (running) return running;
  const next = load(photo).then((picture) => {
    const shown = { photo, picture, strength: shadeStrength(brightness(picture)) };
    loaded.set(key, shown);
    // Each one takes a few megabytes.
    if (loaded.size > 6) loaded.delete(loaded.keys().next().value!);
    return shown;
  });
  coming.set(key, next);
  void next.catch(() => {}).finally(() => coming.delete(key));
  return next;
}
export const preparePhoto = (photo: AnyPhoto) => void shownPhoto(photo).catch(() => {});

/** Keeps the photo behind the page. Put it around the `Stage`. */
export function PhotoProvider({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [shown, setShown] = useState<Shown>();
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [from, setFrom] = useState(0);
  const [still, setStill] = useState(false);
  const [dark, setDark] = useState(0);
  const darken = useCallback(() => {
    setDark((n) => n + 1);
    return () => setDark((n) => n - 1);
  }, []);
  const claim = useCallback((next: Claim) => {
    setClaims((all) => [...all, next]);
    return () => setClaims((all) => all.filter((item) => item !== next));
  }, []);
  const photo = claims.at(-1)?.photo;
  const wanted = photo && !missing.has(photo.id) ? photo : undefined;

  useEffect(() => {
    // Another page starts with its own photo, not with the one of the page before.
    if (!wanted) return setShown(undefined);
    let current = true;
    shownPhoto(wanted).then(
      (next) => current && setShown(next),
      () => current && setMissing((all) => new Set(all).add(wanted.id)),
    );
    return () => {
      current = false;
    };
  }, [wanted]);
  useEffect(() => {
    const retry = () => setMissing(new Set());
    addEventListener('online', retry);
    return () => removeEventListener('online', retry);
  }, []);

  const covered = Boolean(wanted);

  // The shade starts a little above the first words. It knows its place before the
  // page is painted, because a picture of the page is taken for the change to it.
  useLayoutEffect(() => {
    if (!covered) return;
    let frame = 0;
    const place = () => {
      const words = document.querySelector('[data-on-photo]');
      if (!words) return;
      const column = words.closest('[data-still]');
      const still = Boolean(column && getComputedStyle(column).position === 'sticky');
      setStill(still);
      const top = words.getBoundingClientRect().top + (still ? 0 : scrollY);
      setFrom(Math.max(0, Math.round(top - 12)));
    };
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    place();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      removeEventListener('resize', measure);
    };
  }, [covered, claims]);

  const value = useMemo<Photos>(() => ({ claim, darken, missing }), [claim, darken, missing]);
  // A photo that is ready shows in the first frame. While another one loads, the last one stays.
  const current = wanted && (loaded.get(keyOf(wanted)) ?? shown);
  const stage = useMemo(
    () => ({
      photo: current?.picture ?? null,
      // It is there before the photo, so that a slow photo never shows without it.
      shade: covered ? { from, strength: current?.strength ?? 0.75, still } : undefined,
      night: covered || dark > 0,
    }),
    [current, from, still, covered, dark],
  );
  return (
    <Context value={value}>
      <StageContext value={stage}>{children}</StageContext>
    </Context>
  );
}

/** What the `Stage` of the app needs to show the photo. Spread it there. */
export const usePhotoStage = () => use(StageContext);

/**
 * Puts a photo behind this page for as long as it is mounted. Returns false when there is none to
 * show, so that the page can show its particle picture instead. Never show both.
 */
export function usePhotoPage(photo: AnyPhoto | undefined) {
  const { claim, missing } = use(Context)!;
  const id = photo?.id;
  useLayoutEffect(
    () => (photo ? claim({ photo }) : undefined),
    // Records bring a new object with every change. The same photo needs no new claim.
    [claim, id],
  );
  return Boolean(photo && !missing.has(photo.id));
}

/** Makes the page dark for as long as it shows a photo as a whole, with nothing else beside it. */
export function useDarkRoom() {
  const { darken } = use(Context)!;
  useLayoutEffect(() => darken(), [darken]);
}

export { PhotoChoice } from './choice';
export { photoAddress, PhotoCredit } from './credit';
export {
  draftPhoto,
  isOwn,
  prepareFace,
  preparePicture,
  useFile,
  useOwnPhoto,
  type AnyPhoto,
  type Cover,
  type OwnPhoto,
} from './own';
