import { useSyncExternalStore, type CSSProperties } from 'react';

/** The size of the letters in pixels, from the smallest step to the largest one. */
export const sizes = [15, 17, 19, 21, 24, 28, 33] as const;
export const faces = ['rounded', 'serif', 'kai', 'sans'] as const;
export type Face = (typeof faces)[number];
export const steps = ['small', 'medium', 'large'] as const;
export type Step = (typeof steps)[number];
/** `auto` is the page of the app, light by day and dark at night. */
export const papers = ['auto', 'white', 'cream', 'green', 'dusk', 'night'] as const;
export type Paper = (typeof papers)[number];
/** Which of the two schemes goes with each paper. */
export const schemeOf = {
  white: 'light',
  cream: 'light',
  green: 'light',
  dusk: 'dark',
  night: 'dark',
} as const;

/** How long texts look on this device. A phone and a large screen need not agree. */
export interface Look {
  /** From 1 to the number of sizes. */
  size: number;
  face: Face;
  /** The room between two lines. */
  leading: Step;
  /** The room beside the text. */
  margin: Step;
  paper: Paper;
}
export const usual: Look = {
  ...{ size: 3, face: 'rounded', leading: 'medium' },
  ...{ margin: 'medium', paper: 'auto' },
};

/** A value that an older or newer version kept, or the usual one where it means nothing here. */
export const known = <T>(values: readonly T[], value: unknown, otherwise: T) =>
  values.find((one) => one === value) ?? otherwise;

export function readLook(kept: Partial<Record<keyof Look, unknown>>): Look {
  const { size } = kept;
  return {
    size: known(
      sizes.map((_, at) => at + 1),
      size,
      usual.size,
    ),
    face: known(faces, kept.face, usual.face),
    leading: known(steps, kept.leading, usual.leading),
    margin: known(steps, kept.margin, usual.margin),
    paper: known(papers, kept.paper, usual.paper),
  };
}

/** Settings that stay on this device, for every tab of it. `read` puts right what was kept. */
export function deviceSettings<T extends object>(
  key: string,
  read: (kept: Record<string, unknown>) => T,
) {
  const listeners = new Set<() => void>();
  let raw: string | null | undefined;
  let value: T | undefined;
  const usual = read({});
  const get = () => {
    const next = localStorage.getItem(key);
    if (value && next === raw) return value;
    raw = next;
    try {
      value = read((JSON.parse(next ?? '{}') ?? {}) as Record<string, unknown>);
    } catch {
      value = usual;
    }
    return value;
  };
  const tell = () => {
    for (const listener of listeners) listener();
  };
  return {
    get,
    set(change: Partial<T>) {
      localStorage.setItem(key, JSON.stringify({ ...get(), ...change }));
      tell();
    },
    use: () =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          addEventListener('storage', listener);
          return () => {
            listeners.delete(listener);
            removeEventListener('storage', listener);
          };
        },
        get,
        () => usual,
      ),
  };
}

/** Fonts that the devices bring along, because one more for so many letters would take megabytes. */
const systemFaces = {
  zh: {
    serif:
      "'Songti SC', STSong, 'Source Han Serif SC', 'Noto Serif CJK SC', 'Noto Serif SC', SimSun",
    kai: "'Kaiti SC', STKaiti, KaiTi, 'AR PL UKai CN', 'Songti SC', 'Noto Serif CJK SC'",
  },
  ja: { serif: "'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif CJK JP', 'Noto Serif JP'" },
  ko: { serif: "AppleMyungjo, Batang, 'Noto Serif CJK KR', 'Noto Serif KR'" },
  other: { serif: "Charter, 'Iowan Old Style', 'Palatino Linotype', 'Noto Serif', Georgia" },
};
const scriptOf = (language: string) =>
  (['zh', 'ja', 'ko'] as const).find((one) => language.startsWith(one)) ?? 'other';

/** The brush script only exists for Chinese. */
export const facesFor = (language: string) =>
  faces.filter((face) => face !== 'kai' || scriptOf(language) === 'zh');
export function fontOf(face: Face, language: string) {
  const own: { serif: string; kai?: string } = systemFaces[scriptOf(language)];
  if (face === 'serif' || (face === 'kai' && !own.kai)) return `${own.serif}, serif`;
  if (face === 'kai') return `${own.kai}, serif`;
  return face === 'sans' ? "system-ui, -apple-system, 'Segoe UI', sans-serif" : 'var(--t-font)';
}

const leadings: Record<Step, number> = { small: 1.5, medium: 1.75, large: 2.05 };
const margins: Record<Step, string> = {
  small: 'max(16px, 2.5vw)',
  medium: 'max(24px, 6vw)',
  large: 'max(38px, 11vw)',
};
/** For the element that holds the text. Its own rules use `--r-size`, `--r-leading` and the rest. */
export const styleOf = ({ size, face, leading, margin }: Look, language: string) =>
  ({
    '--r-size': `${sizes[size - 1]}px`,
    '--r-font': fontOf(face, language),
    '--r-leading': leadings[leading],
    '--r-margin': margins[margin],
  }) as CSSProperties;
/** For the element that is the page. It has to paint itself in `--t-page`. */
export const paperOf = ({ paper }: Look) =>
  paper === 'auto' ? {} : { 'data-paper': paper, 'data-theme': schemeOf[paper] };
