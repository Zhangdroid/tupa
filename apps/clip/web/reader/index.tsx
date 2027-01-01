import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { backToApp, stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { Button, calm, Grow, Icon, toast, type IconName } from '@tupa/controls';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { useChanges } from '../app/changes';
import { ButtonSheet } from '../app/keep-sheet';
import { useLibrary } from '../app/library';
import { Shot, Thumb, travel } from '../app/picture';
import { useText } from '../app/texts';
import { useWords } from '../app/words';
import { addMark, putReason, savePlace } from '../core/actions';
import { greet } from '../core/greeting';
import { minutesLeft, shareOf, type Mark, type Page } from '../core/model';
import { passages, wordsOf as plainOf, type Block } from '../page/markdown';
import { measure, paperOf, styleOf, wordsOf, type Measure } from '@tupa/app-web/reading';
import { PageSheet, Parts, PartsSheet, ThoughtSheet, TypeSheet, type Heading } from './sheets';
import { AloudPill, useAloud } from './aloud';
import { Text } from './text';
import { type } from './type';

/** Leads back to the list as it was, with what someone had looked for. */
function useLeave() {
  const router = useRouter();
  const navigate = useNavigate();
  return () => {
    const isAbove = (href: string) =>
      new URL(href, location.origin).pathname.replace(/\/$/, '') === '';
    if (!stepBack(router, isAbove)) void navigate({ to: '/', search: {} });
  };
}

const BarButton = ({
  icon,
  label,
  onClick,
  pressed,
  className,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  className?: string;
}) => (
  <button type="button" aria-label={label} aria-pressed={pressed} {...{ onClick, className }}>
    <Icon name={icon} />
  </button>
);

/** What someone came for: a marked line, or words that the search has found. */
interface Wish {
  mark?: string | undefined;
  find?: string | undefined;
}
export function ReaderPage({ id, ...wish }: Wish & { id: string }) {
  const t = useTranslations();
  const { pages, known } = useLibrary();
  const page = pages.find((one) => one.id === id);
  const router = useRouter();
  const leave = useLeave();
  const title = page?.title;
  useEffect(() => {
    if (title) document.title = title;
    return () => {
      document.title = 'Clip';
    };
  }, [title]);
  if (page) return <Reader {...{ page, wish, leave }} />;
  return (
    <div className="a-home cl-page">
      <header className="cl-bar">
        <BarButton
          icon="left"
          label={t('common.back')}
          onClick={() => backToApp(router) || leave()}
        />
      </header>
      <div className="a-main" data-page>
        {known ? (
          <Empty title={t('read.gone')} action={t('common.back')} onAction={leave} />
        ) : (
          <div aria-busy="true" />
        )}
      </div>
    </div>
  );
}

/** Where the text begins to be read, below the bar. */
const under = 76;
interface Picked {
  words: string;
  place: [number, number];
  /** Above the words, for a mouse. A finger has the menu of the phone there. */
  at: { left: number; top: number };
}

function Reader({ page, wish, leave }: { page: Page; wish: Wish; leave: () => void }) {
  const router = useRouter();
  const t = useTranslations();
  const show = useSheets();
  const store = useRecords();
  const words = useWords();
  const locale = useLocale();
  const look = type.use();
  const { finish, love, say, failed } = useChanges();
  const { mark, find } = wish;
  const [round, setRound] = useState(0);
  const text = useText(page.state === 'kept' ? page : undefined, round);
  const blocks = Array.isArray(text) ? text : undefined;
  const flow = useRef<HTMLDivElement>(null);
  const map = useRef<Measure>(undefined);
  /** From the first line on the screen to the last one, 0 to 1. */
  const [share, setShare] = useState(page.read ? 1 : shareOf(page));
  const [place, setPlace] = useState(page.place);
  const [picked, setPicked] = useState<Picked>();
  const latest = useRef(page);
  latest.current = page;

  const headings = useMemo(() => (blocks ? headingsOf(blocks) : []), [blocks]);
  const here = headings.findLastIndex(({ at }) => at <= place + 1);

  const scrollTo = useCallback((letter: number, smooth = false) => {
    const top = letter ? topOf(map.current, flow.current, letter) : -scrollY;
    if (top === undefined) return;
    const y = letter ? scrollY + top - under - 12 : 0;
    scrollTo_(y, smooth && !calm());
  }, []);

  // The text opens where it was closed, or at the line that someone came for.
  const isPlaced = useRef(false);
  useLayoutEffect(() => {
    if (!blocks) return;
    map.current = measure(flow.current!, 'top');
    if (isPlaced.current) return;
    isPlaced.current = true;
    const { marks, read, place } = latest.current;
    const line =
      marks.find(({ id }) => id === mark)?.place ??
      (find ? foundIn(passages(blocks).join(''), find) : undefined);
    if (line) {
      looked.current = line[0];
      const top = topOf(map.current, flow.current, line[0]);
      const range = find && !mark && map.current.range(...line);
      if (range && 'highlights' in CSS) CSS.highlights.set('cl-found', new Highlight(range));
      if (top !== undefined) scrollTo_(scrollY + top - innerHeight * 0.35, false);
    } else if (!read && shareOf(latest.current) > 0.02) scrollTo(place);
  }, [blocks, mark, find, scrollTo]);
  useEffect(() => () => void CSS.highlights?.delete('cl-found'), []);

  // Every line stands elsewhere in another size, but the one that is read stays where it was.
  const held = useRef(place);
  const setting = [look.size, look.face, look.leading, look.margin].join();
  const drawn = useRef(setting);
  useLayoutEffect(() => {
    if (drawn.current === setting || !map.current) return;
    drawn.current = setting;
    if (held.current) scrollTo(held.current);
    flow.current!.animate({ opacity: [0, 1] }, { duration: calm() ? 120 : 260, easing: 'ease' });
  }, [setting, scrollTo]);

  // What is on the screen.
  const [isAtEnd, setAtEnd] = useState(false);
  useEffect(() => {
    if (!blocks) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const box = flow.current?.getBoundingClientRect();
      if (!box || !map.current) return;
      const [start, end] = [box.top + scrollY - under, box.bottom + scrollY - innerHeight];
      setShare(end > start ? Math.min(1, Math.max(0, (scrollY - start) / (end - start))) : 1);
      setAtEnd(box.bottom <= innerHeight + 4);
      const letter = scrollY < 8 ? 0 : map.current.letterAt(under - box.top);
      held.current = letter;
      setPlace(letter);
    };
    const onScroll = () => void (frame ||= requestAnimationFrame(look));
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
    };
  }, [blocks]);

  // Written a moment after someone stopped, and at once when they leave.
  const saved = useRef(page.place);
  /** Where a found line or a mark has led to. */
  const looked = useRef<number>(undefined);
  const now = useRef(place);
  now.current = place;
  const keepPlace = useCallback(() => {
    const own = latest.current;
    // What was read stays read, also when someone looks something up in it.
    if (own.read || now.current === saved.current || own.state !== 'kept') return;
    // Looking something up is not reading. Whoever goes on from there for a while is.
    if (looked.current !== undefined && Math.abs(now.current - looked.current) < 1500) return;
    looked.current = undefined;
    saved.current = now.current;
    savePlace(store, own, now.current, today()).catch((error: unknown) => console.error(error));
  }, [store]);
  useEffect(() => {
    const timer = setTimeout(keepPlace, 1200);
    return () => clearTimeout(timer);
  }, [place, keepPlace]);
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && keepPlace();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      keepPlace();
    };
  }, [keepPlace]);

  // Whoever arrives at the end after a while of reading has read it. A glance does not count.
  const spent = useRef(0);
  const isTold = useRef(Boolean(page.read));
  useEffect(() => {
    if (!blocks) return;
    const enough = page.minutes * 60 * 0.3 * (1 - (page.read ? 0 : shareOf(latest.current)));
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      spent.current++;
      if (!isAtEnd || isTold.current || spent.current < Math.max(15, enough)) return;
      isTold.current = true;
      void finish(latest.current);
    }, 1000);
    return () => clearInterval(timer);
    // Only the end of the text matters here.
  }, [blocks, isAtEnd]);

  useEffect(() => {
    let timer = 0;
    const onSelect = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = getSelection();
        const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
        if (!range || range.collapsed || !map.current) return setPicked(undefined);
        if (!flow.current?.contains(range.commonAncestorContainer)) return setPicked(undefined);
        const words = wordsOf(range);
        if (!words) return setPicked(undefined);
        const { left, width, top } = range.getBoundingClientRect();
        setPicked({
          words,
          place: [
            map.current.offsetOf(range.startContainer, range.startOffset),
            map.current.offsetOf(range.endContainer, range.endOffset),
          ],
          at: { left: left + width / 2, top: top + scrollY },
        });
      }, 160);
    };
    document.addEventListener('selectionchange', onSelect);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelect);
    };
  }, []);

  // The marked lines are lit without touching the text.
  useEffect(() => {
    if (!blocks || !('highlights' in CSS)) return;
    const ranges = page.marks.flatMap(({ place }) =>
      place ? (map.current?.range(...place) ?? []) : [],
    );
    CSS.highlights.set('cl-mark', new Highlight(...ranges));
    return () => void CSS.highlights.delete('cl-mark');
  }, [page.marks, blocks, setting]);

  const wordsBetween = (from: number, until: number) => {
    const range = map.current?.range(from, until);
    return range ? wordsOf(range) : '';
  };
  const keepMark = async ({ words: quote, place }: Picked, thought = '') => {
    getSelection()?.removeAllRanges();
    try {
      const own = { quote, thought, place };
      say(t('mark.said'), await addMark(store, latest.current, own, today(), wordsBetween));
    } catch (error) {
      failed(error);
    }
  };
  const openMark = (mark: Mark) =>
    show((sheet) => <ThoughtSheet {...sheet} mark={mark} quote={mark.quote} />);
  const onClick = (event: React.MouseEvent) => {
    if (!getSelection()?.isCollapsed || (event.target as Element).closest('a, pre, .cl-table'))
      return;
    const found = page.marks.find(({ place }) =>
      [...((place && map.current?.range(...place)?.getClientRects()) ?? [])].some(
        ({ left, right, top, bottom }) =>
          event.clientX >= left &&
          event.clientX <= right &&
          event.clientY >= top - 3 &&
          event.clientY <= bottom + 3,
      ),
    );
    if (found) openMark(found);
  };

  const jump = (at: number) => scrollTo(at, true);
  // The same sum as on the first screen, so that both say the same.
  const left = page.read ? 0 : isAtEnd ? 1 : minutesLeft({ ...page, place });
  const origin = words.origin(page);
  // Some sites do not say it. Then it is most likely the one of the reader.
  const language = page.language || locale;
  const aloud = useAloud(flow, map, language);
  const send = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: page.title, url: page.url });
      await navigator.clipboard.writeText(page.url);
      toast(t('read.copied'));
    } catch (error) {
      // Closing the menu is an answer too.
      if (!(error instanceof DOMException && error.name === 'AbortError')) failed(error);
    }
  };
  return (
    <div
      className="a-home cl-page"
      style={styleOf(look, language)}
      data-margin={look.margin}
      {...paperOf(look)}
    >
      <header className="cl-bar">
        <BarButton
          icon="left"
          label={t('common.back')}
          onClick={() => backToApp(router) || leave()}
        />
        <p aria-live="off">{blocks && left > 0 && t('read.left', { minutes: left })}</p>
        {headings.length > 2 && (
          <BarButton
            icon="list"
            label={t('read.parts')}
            className="cl-narrow"
            onClick={() =>
              show((sheet) => <PartsSheet {...sheet} {...{ headings, here }} onJump={jump} />)
            }
          />
        )}
        {blocks && (
          <BarButton
            icon="music"
            label={t('reading.aloud.listen')}
            pressed={aloud.phase !== 'off'}
            onClick={() =>
              aloud.phase === 'off' ? void aloud.start(place) : aloud.speaker.current!.stop()
            }
          />
        )}
        {blocks && (
          <button
            type="button"
            className="cl-type"
            aria-label={t('type.title')}
            onClick={() => show((sheet) => <TypeSheet {...sheet} language={language} />)}
          >
            <span aria-hidden="true">{t('type.sign')}</span>
          </button>
        )}
        <BarButton
          icon="star"
          label={t('read.love')}
          pressed={page.loved}
          onClick={() => love(page)}
        />
        <BarButton
          icon="edit"
          label={t('edit.title')}
          onClick={() => show((sheet) => <PageSheet {...sheet} page={page} />)}
        />
        <i
          className="cl-way"
          style={{ '--share': blocks ? share : 0 } as CSSProperties}
          aria-hidden="true"
        />
      </header>
      <div className="a-main" data-page>
        <div className="cl-sheet" lang={page.language || undefined}>
          {headings.length > 2 && (
            <nav className="cl-aside" aria-label={t('read.parts')}>
              <Parts {...{ headings, here }} onJump={jump} />
            </nav>
          )}
          <article>
            <div className="cl-head">
              <div className="cl-from">
                <a href={page.url} target="_blank" rel="noreferrer">
                  {page.site}
                  <Icon name="arrow-up" />
                </a>
                <button type="button" onClick={() => void send()}>
                  <Icon name="share" />
                  {t('read.share')}
                </button>
              </div>
              <Grow>
                <h1 className="t-title">{page.title}</h1>
              </Grow>
              {origin && <p>{origin}</p>}
              {page.cover && !isInText(blocks, page) && (
                <div style={travel(page)}>
                  <Shot picture={page.cover} />
                </div>
              )}
            </div>
            {page.state === 'none' ? (
              <NoText page={page} />
            ) : page.state === 'waiting' || text === 'loading' ? (
              <div className="cl-coming" role="status" aria-busy="true">
                <span className="a-unseen">{t('read.coming')}</span>
                {[100, 94, 98, 60].map((width) => (
                  <i key={width} style={{ width: `${width}%` }} />
                ))}
              </div>
            ) : text === 'away' ? (
              <div className="cl-note">
                <p>{t('read.away')}</p>
                <Button onClick={() => setRound(round + 1)}>{t('read.again')}</Button>
              </div>
            ) : (
              // Pressing a marked line opens it. The list below offers the same to the keyboard.
              <div className="cl-flow">
                <div ref={flow} className="cl-text" data-long="" onClick={onClick}>
                  <Text blocks={text} pictures={page.pictures} />
                </div>
                <Margin marks={page.marks} map={map} setting={setting} onOpen={openMark} />
              </div>
            )}
            {(blocks || page.state === 'none') && (
              <End
                page={page}
                onMark={openMark}
                onFinish={(isRead) => {
                  isTold.current = true;
                  // It goes back to its beginning, so nothing of this visit is written over that.
                  saved.current = now.current;
                  void finish(page, isRead);
                }}
              />
            )}
          </article>
        </div>
      </div>
      <AloudPill {...aloud} />
      {picked && (
        // The words stay chosen while a button is pressed.
        <div
          className="cl-pick"
          style={{ '--x': `${picked.at.left}px`, '--y': `${picked.at.top}px` } as CSSProperties}
          onPointerDown={(event) => event.preventDefault()}
        >
          <button type="button" onClick={() => void keepMark(picked)}>
            {t('mark.mark')}
          </button>
          <button
            type="button"
            onClick={() =>
              show((sheet) => (
                <ThoughtSheet
                  {...sheet}
                  quote={picked.words}
                  onSave={(thought) => keepMark(picked, thought)}
                />
              ))
            }
          >
            {t('mark.think')}
          </button>
        </div>
      )}
    </div>
  );
}

/** On a wide screen a thought stands beside its line. Elsewhere it is one tap away. */
function Margin({
  marks,
  map,
  setting,
  onOpen,
}: {
  marks: readonly Mark[];
  map: RefObject<Measure | undefined>;
  setting: string;
  onOpen: (mark: Mark) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = box.current!;
    const place = () => {
      let free = 0;
      for (const [index, note] of [...own.children].entries()) {
        const at = thoughts[index]!.place;
        const top = (at && map.current?.placeOf(at[0])) ?? 0;
        // Two lines close to each other push their thoughts apart.
        const next = Math.max(free, top);
        (note as HTMLElement).style.top = `${next}px`;
        free = next + (note as HTMLElement).offsetHeight + 14;
      }
    };
    place();
    // Pictures and letters that arrive later move the lines.
    const seen = new ResizeObserver(place);
    seen.observe(own.parentElement!);
    return () => seen.disconnect();
  });
  const thoughts = marks.filter(({ thought }) => thought);
  return (
    <div ref={box} className="cl-margin" data-setting={setting}>
      {thoughts.map((mark) => (
        <button key={mark.id} type="button" onClick={() => onOpen(mark)}>
          <b>{mark.thought}</b>
        </button>
      ))}
    </div>
  );
}
const scrollTo_ = (top: number, smooth: boolean) =>
  window.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });

/** The first of the words in the text. Without accents it is as long as before in nearly every text. */
function foundIn(text: string, query: string): [number, number] | undefined {
  const small = text.toLowerCase();
  const [first] = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => [small.indexOf(word), word.length] as const)
    .filter(([at]) => at >= 0)
    .sort(([a], [b]) => a - b);
  return first && [first[0], first[0] + first[1]];
}

/** How far down in the window a letter stands. */
function topOf(map: Measure | undefined, flow: HTMLElement | null, letter: number) {
  const place = map?.placeOf(letter);
  return place === undefined || !flow ? undefined : place + flow.getBoundingClientRect().top;
}

/** The same picture twice on one page helps nobody. */
const isInText = (blocks: readonly Block[] | undefined, { coverFrom }: Page) =>
  blocks?.some((block) => block.kind === 'picture' && block.src === coverFrom);

function headingsOf(blocks: readonly Block[]): Heading[] {
  let at = 0;
  return blocks.flatMap((block, index) => {
    const start = at;
    at += passages([block]).join('').length;
    return block.kind === 'heading'
      ? [{ id: String(index), level: block.level, title: plainOf(block.children), at: start }]
      : [];
  });
}

/** Says why there is nothing to read, and what can be done about it. */
function NoText({ page }: { page: Page }) {
  const t = useTranslations('read');
  const store = useRecords();
  const show = useSheets();
  const { failed } = useChanges();
  const why = page.why ?? 'empty';
  return (
    <div className="cl-note">
      {page.excerpt && <p className="cl-excerpt">{page.excerpt}</p>}
      <p>{t(`why.${why}`)}</p>
      <div>
        <Button variant="primary" onClick={() => open(page.url, '_blank', 'noreferrer')}>
          {t('original')}
        </Button>
        {['unreachable', 'missing', 'off'].includes(why) && (
          <Button variant="ghost" onClick={() => void putReason(store, page).catch(failed)}>
            {t('again')}
          </Button>
        )}
        {['closed', 'empty'].includes(why) && (
          <span className="cl-mouse">
            <Button variant="ghost" onClick={() => show((sheet) => <ButtonSheet {...sheet} />)}>
              {t('getButton')}
            </Button>
          </span>
        )}
      </div>
    </div>
  );
}

/** Below the last line: what was marked, whether it is read, and what comes next. */
function End({
  page,
  onMark,
  onFinish,
}: {
  page: Page;
  onMark: (mark: Mark) => void;
  onFinish: (isRead: boolean) => void;
}) {
  const t = useTranslations();
  const words = useWords();
  const { pages } = useLibrary();
  const next = useMemo(
    () =>
      page.read
        ? greet(
            pages.filter(({ id }) => id !== page.id),
            today(),
            new Date().getHours(),
          ).page
        : undefined,
    [pages, page],
  );
  return (
    <footer className="cl-end">
      <Grow>
        {page.marks.length > 0 && (
          <section className="cl-lines">
            <h2 className="t-heading">{t('mark.lines')}</h2>
            <ul>
              {page.marks.map((mark) => (
                <li key={mark.id}>
                  <button type="button" onClick={() => onMark(mark)}>
                    <b>{mark.quote}</b>
                    {mark.thought && <span>{mark.thought}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Grow>
      <div className="cl-done">
        {page.read ? (
          <>
            <p>
              <Icon name="check" />
              {t('read.done', { day: words.day(page.read) })}
            </p>
            <Button variant="ghost" onClick={() => onFinish(false)}>
              {t('read.back')}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => onFinish(true)}>
            {t('read.finish')}
          </Button>
        )}
      </div>
      <Grow>
        {next && (
          <Link to="/$pageId" params={{ pageId: next.id }} className="cl-next">
            <span>
              <small>{t('read.next')}</small>
              <b>{next.title}</b>
              <span>
                {[next.site, next.minutes && t('read.minutes', { minutes: minutesLeft(next) })]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <Thumb page={next} />
          </Link>
        )}
      </Grow>
    </footer>
  );
}
