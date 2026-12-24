import { Link } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSmall } from '@tupa/app-web/photo/small';
import { Icon } from '@tupa/controls';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { Chapter } from '../core/chapters';
import type { Photo } from '../core/model';
import { between, layOut, type Head, type Tile, type Wall } from '../core/wall';
import { useLibrary } from './library';
import { knownRatio, rememberRatio } from './ratios';
import { useWords } from './words';

export interface WallHandle {
  /** Scrolls to the start of a chapter. */
  show: (key: string) => void;
  /** Brings a photo into view without a motion, for the way back from it. */
  reveal: (id: string) => void;
}

const HEAD = { font: '680 20px', line: 26, facts: 21, below: 12 };
let ruler: CanvasRenderingContext2D | null | undefined;
/** Nothing where there is no canvas, as in a test. */
function widthIn(font: string) {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return () => 0;
  ruler.font = `${font} ${getComputedStyle(document.body).fontFamily}`;
  // The page sets the letters a little wider than the canvas.
  return (text: string) => ruler!.measureText(text).width * 1.02;
}
/** How many lines a title takes. It is known before the title is on the page, so nothing jumps. */
function linesOf(text: string, width: number) {
  const widthOf = widthIn(HEAD.font);
  // Chinese and Japanese may break after every sign.
  const parts = text.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|\S+\s*|\s+/gu) ?? [];
  let [lines, filled] = [1, 0];
  for (const part of parts) {
    const own = widthOf(part);
    if (filled && filled + own > width) [lines, filled] = [lines + 1, 0];
    filled += own;
  }
  return lines;
}

/** As many facts as fit on one line. The rest is on the photos. */
function lineOf(facts: readonly string[], width: number) {
  const widthOf = widthIn('400 14px');
  let line = facts[0] ?? '';
  for (const [at, fact] of facts.entries()) {
    if (!at) continue;
    const longer = `${line} · ${fact}`;
    const left = facts.length - at;
    // The number of those that are left out needs room too.
    if (widthOf(left > 1 ? `${longer} +${left}` : longer) > width) return `${line} +${left}`;
    line = longer;
  }
  return line;
}

/** The names over a chapter. */
export function useTitles() {
  const t = useTranslations('wall');
  const words = useWords();
  const { placeOf } = useLibrary();
  return useMemo(
    () => ({
      title: ({ key, trip, to }: Chapter) =>
        key === 'new' ? t('new') : key.length === 4 ? key : (trip?.title ?? words.month(to)),
      facts({ key, trip, photos, from, to }: Chapter) {
        const count = t('photos', { count: photos.length });
        if (trip) return [words.range(from, to), count];
        const places = [...new Set(photos.flatMap((photo) => placeOf(photo) ?? []))];
        return [count, ...(key === 'new' ? [] : places)];
      },
    }),
    [t, words, placeOf],
  );
}

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current!;
    const read = () => setWidth(element.clientWidth);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(element);
    return () => seen.disconnect();
  }, [ref]);
  return width;
}

/** The part of the wall near the window, in steps, so that most scrolling renders nothing. */
const STEP = 400;
function useWindow(ref: React.RefObject<HTMLElement | null>) {
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(() => innerHeight);
  useLayoutEffect(() => {
    const read = () => {
      const from = -ref.current!.getBoundingClientRect().top;
      setTop(Math.floor(from / STEP) * STEP);
      setHeight(innerHeight);
    };
    read();
    addEventListener('scroll', read, { passive: true });
    addEventListener('resize', read);
    const moved = new ResizeObserver(read);
    moved.observe(document.body);
    return () => {
      removeEventListener('scroll', read);
      removeEventListener('resize', read);
      moved.disconnect();
    };
  }, [ref]);
  return [top - 800, top + height + STEP + 800] as const;
}

const rowFor = (width: number) => (width < 560 ? 132 : width < 1000 ? 190 : 236);

/** Every photo in its own shape, in chapters. Only what is near the window is on the page. */
export function PhotoWall({
  chapters,
  ref,
}: {
  chapters: readonly Chapter[];
  ref?: Ref<WallHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [from, to] = useWindow(box);
  const titles = useTitles();
  // What a photo turns out to be on this visit counts from the next one on, or the wall would jump.
  const ratioOf = useCallback((photo: Photo) => photo.ratio ?? knownRatio(photo.assetId) ?? 1, []);
  const wall = useMemo<Wall>(
    () =>
      width
        ? layOut(chapters, {
            ...{ width, ratioOf, row: rowFor(width), gap: width < 560 ? 4 : 6 },
            headHeight: (chapter, wide) =>
              linesOf(titles.title(chapter), wide) * HEAD.line + HEAD.facts + HEAD.below,
          })
        : { tiles: [], heads: [], height: 0 },
    [chapters, width, ratioOf, titles],
  );
  // Things glide to a new place when photos come and go, but not while a window changes its size.
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(width), 300);
    return () => clearTimeout(timer);
  }, [width]);

  const latest = useRef(wall);
  latest.current = wall;
  useImperativeHandle(ref, () => {
    const start = () => box.current!.getBoundingClientRect().top + scrollY;
    return {
      show(key) {
        const head = latest.current.heads.find(({ chapter }) => chapter.key === key);
        if (head) scrollTo({ top: start() + head.y - 24 });
      },
      reveal(id) {
        const tile = latest.current.tiles.find(({ photo }) => photo.id === id);
        if (!tile) return;
        const top = start() + tile.y;
        if (top > scrollY + 60 && top + tile.height < scrollY + innerHeight - 60) return;
        scrollTo({ top: top - (innerHeight - tile.height) / 2, behavior: 'instant' });
      },
    };
  }, []);

  return (
    <div
      ref={box}
      className="ph-wall"
      style={{ height: wall.height }}
      data-moves={(settled > 0 && settled === width) || undefined}
    >
      {between(wall.heads, from, to).map((head) => (
        <Title key={head.chapter.key} {...head} titles={titles} />
      ))}
      {between(wall.tiles, from, to).map((tile) => (
        <Picture key={tile.photo.id} {...tile} />
      ))}
    </div>
  );
}

function Title({ chapter, x, y, width, titles }: Head & { titles: ReturnType<typeof useTitles> }) {
  return (
    <header style={{ width, translate: `${x}px ${y}px` }}>
      <h2 className="t-heading">{titles.title(chapter)}</h2>
      <p>{lineOf(titles.facts(chapter), width)}</p>
    </header>
  );
}

function Picture({ photo, x, y, width, height }: Tile) {
  const words = useWords();
  const small = useSmall(photo);
  const { assetId, ratio } = photo;
  useEffect(() => {
    if (small && !ratio) rememberRatio(assetId, small.ratio);
  }, [small, ratio, assetId]);
  return (
    <Link
      to="/$photoId"
      params={{ photoId: photo.id }}
      search
      resetScroll={false}
      viewTransition={false}
      className="ph-tile"
      data-tile={photo.id}
      aria-label={words.name(photo)}
      style={{ width, height, translate: `${x}px ${y}px` }}
    >
      {small && <img src={small.url} alt="" draggable={false} />}
      {small === null && <Icon name={photo.isFilm ? 'film' : 'photo'} />}
      {(photo.isFilm || photo.favorite) && (
        <span className="ph-marks">
          {photo.favorite && <Icon name="star" className="ph-full" />}
          {photo.isFilm && (
            <>
              <Icon name="film" />
              {photo.duration !== undefined && (
                <span className="t-num">{words.length(photo.duration)}</span>
              )}
            </>
          )}
        </span>
      )}
    </Link>
  );
}
