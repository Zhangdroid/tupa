import { useRouter } from '@tanstack/react-router';
import { usePreferences } from '@tupa/account/react';
import { stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import {
  nextRate,
  paperOf,
  schemeOf,
  type Sentence,
  Speaker,
  styleOf,
  voicesFor,
  wordsOf,
  type Phase,
} from '@tupa/app-web/reading';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import {
  Icon,
  setDockToast,
  setScheme,
  toast,
  toastTime,
  type IconName,
  type ToastOptions,
} from '@tupa/controls';
import { useDockLabels } from '@tupa/app-web/app';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { useChanges } from '../app/changes';
import { useLibrary } from '../app/library';
import { NoteForm } from '../app/note-form';
import { BarButton } from '../app/page';
import { addNote, savePlace } from '../core/actions';
import { pageAt, type Book, type BookFile } from '../core/model';
import type { Ebook } from '../ebook';
import { useAwake } from './awake';
import { BookView } from './book-view';
import { useEbook } from './open';
import { wide } from './pages';
import { paces, settings } from './settings';
import { Contents, End, Footnote, Picture, ReaderSettingsSheet, Search } from './sheets';
import type { Hit } from './text';
import type { Shown, View } from './view';

/** Leads back to the screen that the book was opened from, or to the shelf. */
function useLeave() {
  const router = useRouter();
  return useCallback(() => {
    if (!stepBack(router, () => true)) void router.navigate({ to: '/', replace: true });
  }, [router]);
}

export function ReaderPage({ id }: { id: string }) {
  const t = useTranslations('read');
  const tb = useTranslations('book');
  const { books, known } = useLibrary();
  const book = books.find((one) => one.id === id);
  const file = book?.file;
  const opened = useEbook(file);
  const leave = useLeave();
  const title = book?.title;
  useEffect(() => {
    if (title) document.title = title;
    return () => {
      document.title = 'Book';
    };
  }, [title]);
  if (book && opened.state === 'open')
    return (
      <Reader key={book.file.assetId} {...{ book, leave }} file={book.file} ebook={opened.ebook} />
    );
  const isGone = known && !book;
  return (
    <div className="bk-read">
      <header className="bk-bar-top">
        <BarButton icon="left" label={t('leave')} onClick={leave} />
        {book && <h1>{book.short}</h1>}
      </header>
      {isGone ? (
        <Empty title={tb('gone')} action={tb('toHome')} onAction={leave} />
      ) : opened.state === 'failed' ? (
        <Empty
          title={t(opened.reason === 'away' ? 'away' : 'broken')}
          body={opened.reason === 'away' ? t('awayBody') : t('brokenBody')}
          action={t('retry')}
          onAction={opened.again}
        />
      ) : (
        <div aria-busy="true" />
      )}
    </div>
  );
}

interface Picked {
  words: string;
  place: [number, number];
}
/** Letters that someone reads in a minute, from slow to fast. A word takes more of them in Latin. */
const speeds = [220, 320, 450, 620, 850];
const perMinute = (pace: number, language: string) =>
  speeds[pace - 1]! * (/^(?:zh|ja|ko)/.test(language) ? 1 : 2.7);

const mark = (name: string, ranges: Range[]) => {
  if ('highlights' in CSS) CSS.highlights.set(name, new Highlight(...ranges));
};

function Reader({
  book,
  file,
  ebook,
  leave,
}: {
  book: Book;
  file: BookFile;
  ebook: Ebook;
  leave: () => void;
}) {
  const t = useTranslations('read');
  const aloud = useTranslations('reading.aloud');
  const show = useSheets();
  const store = useRecords();
  const { say, failed } = useChanges();
  const { letters, chapters, language } = ebook;
  const { pages } = book;
  const look = settings.use();
  const { colors } = usePreferences();
  const view = useRef<View>(null);
  const root = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Shown>(() => ({
    ...{ place: file.place, until: file.place, section: 0, page: 0, count: 1 },
    ...{ isFirst: false, isLast: false },
  }));
  const { place } = shown;
  /** Counts how often other sections came on the page, to draw the marks again. */
  const [pieces, setPieces] = useState(0);
  const onPieces = useCallback(() => setPieces((n) => n + 1), []);
  const [isWide, setWide] = useState(false);
  // They cover some lines of a phone, so only a newcomer finds them open.
  const [bars, setBars] = useState(() => !settings.get().met);
  const [picked, setPicked] = useState<Picked>();
  /** Where someone was before they followed a link or the contents. */
  const [before, setBefore] = useState<number>();
  const [hits, setHits] = useState<readonly Hit[]>([]);
  const query = useRef('');
  /** Whether someone has moved, so that a place from another device no longer wins. */
  const moved = useRef(false);

  useEffect(() => {
    const element = root.current!;
    const observer = new ResizeObserver(() => setWide(element.clientWidth >= wide));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The sheets over the page are as dark as its paper.
  const scheme = look.paper === 'auto' ? undefined : schemeOf[look.paper];
  useEffect(() => {
    if (!scheme) return;
    setScheme(scheme);
    return () => setScheme(colors ?? 'system');
  }, [scheme, colors]);

  const chapterAt = useCallback(
    (letter: number) => chapters.findLast(({ at }) => at <= letter)?.title ?? '',
    [chapters],
  );
  const label = useCallback(
    ({ place, until, section, page, count }: Shown) => {
      const from = pageAt(pages, letters, place);
      // Two pages beside each other have two numbers.
      const to = isWide && look.spread ? pageAt(pages, letters, Math.max(place, until - 1)) : from;
      const { start, letters: own } = ebook.sections[section]!;
      const end = start + own;
      const chapter = chapterAt(place);
      // What is left of the chapter is only known when it ends where this part of the file does.
      const endsHere =
        look.turning !== 'scroll' &&
        chapters.length > 0 &&
        (end >= letters || chapters.some(({ at }) => at === end)) &&
        !chapters.some(({ at }) => at > place && at < end);
      return {
        // The first page of a chapter has its name in large letters already.
        head: page === 0 && place === start ? book.short : chapter || book.short,
        left: endsHere
          ? t('chapter', { count: count - 1 - page })
          : look.turning === 'scroll'
            ? chapter
            : '',
        right: t('pageShort', { page: to > from ? `${from}–${to}` : from, pages }),
      };
    },
    [ebook, chapters, chapterAt, letters, pages, book.short, look.turning, look.spread, isWide, t],
  );

  // ---------- where someone is ----------
  // Written a moment after the page was turned, and at once when someone leaves.
  const latest = useRef({ file, shown });
  latest.current = { file, shown };
  const saved = useRef<{ place: number; done: boolean }>(undefined);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const keep = useCallback(() => {
    const { file, shown } = latest.current;
    const next = moved.current
      ? { place: shown.place, done: shown.isLast }
      : { place: file.place, done: file.done };
    if (saved.current?.place === next.place && saved.current.done === next.done) return;
    saved.current = next;
    saving.current = saving.current
      .then(() => savePlace(store, file, next.place, next.done))
      .catch((error: unknown) => console.error(error));
  }, [store]);
  useEffect(() => {
    const timer = setTimeout(keep, 900);
    return () => clearTimeout(timer);
  }, [place, shown.isLast, keep]);
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && keep();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      keep();
    };
  }, [keep]);
  // Another device has read on. Whoever has not turned a page here goes on from there.
  useEffect(() => {
    if (!moved.current && saved.current && file.place !== saved.current.place) {
      saved.current = { place: file.place, done: file.done };
      view.current!.go(file.place);
    }
  }, [file.place, file.done]);
  useEffect(
    () => () => {
      if (moved.current) settings.set({ met: true });
    },
    [],
  );
  useAwake(place);

  // ---------- moving ----------
  const [mode, setMode] = useState<{ kind: 'none' | 'auto' | 'voice'; phase: Phase }>({
    ...{ kind: 'none', phase: 'off' },
  });
  const onTurn = useCallback((by: 1 | -1) => {
    moved.current = true;
    if (by > 0) setBefore(undefined);
    setBars(false);
    setHits([]);
  }, []);
  const end = () =>
    show((sheet) => (
      <End
        {...sheet}
        book={book}
        onLeave={leave}
        onAgain={() => {
          moved.current = true;
          view.current!.go(0);
        }}
      />
    ));
  /** `isQuiet` leaves the bars as they are, because the button stands in them. */
  const turn = (by: 1 | -1, isQuiet = false) => {
    getSelection()?.removeAllRanges();
    if (view.current!.turn(by)) {
      const were = bars;
      onTurn(by);
      if (isQuiet) setBars(were);
    } else if (by > 0) end();
  };
  const jump = (to: number) => {
    moved.current = true;
    setHits([]);
    // Looking something up is not reading on, so the way back stays.
    if (to < place - 400 || to > shown.until + 400) setBefore((was) => was ?? place);
    view.current!.go(to);
    speaker.current?.phaseNow === 'on' && speaker.current.start(to);
  };
  /** The bars of a phone lie over some lines, so nobody reads on below them: there one goes by chapters. */
  const byChapters = !isWide && chapters.length > 1;
  const chapterBeside = (by: 1 | -1) =>
    by > 0
      ? chapters.find(({ at }) => at > place)
      : // From its middle a chapter begins again first.
        chapters.findLast(({ at }) => at < place);
  const jumpRef = useRef(jump);
  jumpRef.current = jump;

  // ---------- reading aloud ----------
  const [spoken, setSpoken] = useState<Sentence>();
  const speaker = useRef<Speaker>(undefined);
  useEffect(() => {
    // Chrome only looks for its voices when it is asked.
    void voicesFor(language);
    const made = new Speaker(
      ebook,
      ({ phase, sentence }) => {
        setMode((was) =>
          phase === 'off'
            ? was.kind === 'voice'
              ? { kind: 'none', phase }
              : was
            : { kind: 'voice', phase },
        );
        setSpoken(phase === 'off' ? undefined : sentence);
        if (phase === 'on' && sentence) {
          moved.current = true;
          view.current?.reveal(sentence.from);
        }
      },
      settings.get,
      () => toast(aloud('noVoice')),
    );
    speaker.current = made;
    return () => made.stop();
  }, [ebook, language, aloud]);
  const listen = (from: number) => {
    void voicesFor(language).then((voices) => {
      if (!voices.length) return toast(aloud('noVoice'));
      setBars(false);
      speaker.current!.start(from);
    });
  };
  const { rate, voice } = look;
  useEffect(() => {
    if (speaker.current?.phaseNow === 'on') speaker.current.resume();
  }, [rate, voice]);

  // ---------- turning by itself ----------
  const isAuto = mode.kind === 'auto' && mode.phase === 'on';
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const { pace } = look;
  useEffect(() => {
    if (!isAuto) return;
    const { until } = latest.current.shown;
    const rate = perMinute(pace, language) / 60_000;
    if (look.turning === 'scroll') {
      let frame = 0;
      let last = performance.now();
      const step = (now: number) => {
        const { shown } = latest.current;
        const host = root.current!.querySelector('.bk-strip');
        if (shown.isLast || !host) return setMode({ kind: 'none', phase: 'off' });
        // A covered page waits.
        if (!document.querySelector('dialog[open]')) {
          const density = Math.max(40, shown.until - shown.place) / host.clientHeight;
          moved.current = true;
          view.current!.creep?.((Math.min(100, now - last) * rate) / density);
        }
        last = now;
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
      return () => cancelAnimationFrame(frame);
    }
    // At least a moment for a page with only a title or a picture on it.
    const time = Math.max(2500, (until - place) / rate);
    const meter = root
      .current!.querySelector('.bk-meter')
      ?.animate({ transform: ['scaleX(0)', 'scaleX(1)'] }, { duration: time, fill: 'both' });
    let gone = 0;
    const timer = setInterval(() => {
      if (document.querySelector('dialog[open]')) return meter?.pause();
      if (meter?.playState === 'paused') meter.play();
      gone += 250;
      if (gone < time) return;
      if (latest.current.shown.isLast) setMode({ kind: 'none', phase: 'off' });
      else turnRef.current(1);
    }, 250);
    return () => {
      clearInterval(timer);
      meter?.cancel();
    };
  }, [isAuto, place, look.turning === 'scroll', pace, language]);
  const stop = () => {
    speaker.current?.stop();
    setMode({ kind: 'none', phase: 'off' });
  };

  // ---------- keys, wheel and fingers ----------
  const search = () =>
    show((sheet) => (
      <Search
        {...{ ...sheet, book, ebook }}
        start={query.current}
        onQuery={(next) => (query.current = next)}
        onJump={(to, found) => {
          jumpRef.current(to);
          setHits(found);
        }}
      />
    ));
  const searchRef = useRef(search);
  searchRef.current = search;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
      // The browser would only find what is on this page.
      if ((event.metaKey || event.ctrlKey) && event.key === 'f') {
        event.preventDefault();
        return searchRef.current();
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const on = event.target as Element;
      if (on.closest('input, textarea') || (event.key === ' ' && on.closest('button'))) return;
      const by = {
        ArrowRight: 1,
        PageDown: 1,
        ' ': event.shiftKey ? -1 : 1,
        ArrowLeft: -1,
        PageUp: -1,
      }[event.key] as -1 | 1 | undefined;
      if (!by) return;
      event.preventDefault();
      turnRef.current(by);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  // Two fingers on a trackpad turn one page, however far they go.
  const rest = useRef(0);
  const onWheel = (event: React.WheelEvent) => {
    if (look.turning === 'scroll') return;
    const by = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const isGoingOn = event.timeStamp - rest.current < 180;
    if (isGoingOn || Math.abs(by) > 8) rest.current = event.timeStamp;
    if (!isGoingOn && Math.abs(by) > 8) turn(by > 0 ? 1 : -1);
  };
  const down = useRef({ x: 0, y: 0, isMouse: false });
  const onPointerDown = ({ clientX: x, clientY: y, pointerType }: PointerEvent) => {
    down.current = { x, y, isMouse: pointerType === 'mouse' };
  };
  const waiting = useRef(0);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const onClick = (event: MouseEvent<HTMLElement>) => {
    const { target, currentTarget, detail, clientX: x, clientY: y } = event;
    clearTimeout(waiting.current);
    // Two presses of a mouse on a word mark it, so one press on the text waits for the second.
    const isOnText =
      down.current.isMouse && (target as Element).closest('.bk-flow :is(p, li, h1, h2, h3, h4, a)');
    if (!isOnText || (target as Element).closest('a'))
      return press(x, y, target as Element, currentTarget);
    if (detail === 1)
      waiting.current = window.setTimeout(press, 260, x, y, target as Element, currentTarget);
  };
  const press = (x: number, y: number, target: Element, sheet: Element) => {
    if (Math.hypot(x - down.current.x, y - down.current.y) > 10) return;
    if (!getSelection()?.isCollapsed) return;
    const link = target.closest('a');
    if (link) {
      const note = link.dataset.note !== undefined && ebook.noteAt(link.dataset.to!);
      if (note) return show((sheet) => <Footnote {...sheet} words={note} lang={language} />);
      const to = link.dataset.to && ebook.find(link.dataset.to);
      if (typeof to === 'number') jump(to);
      return;
    }
    // Pressing beside the words that were marked only lets go of them.
    if (picked) return setPicked(undefined);
    const note = book.notes.find(
      ({ place, foreign }) =>
        place &&
        !foreign &&
        rangesOf(place).some((range) =>
          [...range.getClientRects()].some(
            (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
          ),
        ),
    );
    if (note) return show((sheet) => <NoteForm {...sheet} book={book} note={note} />);
    if (isAuto) {
      setMode({ kind: 'auto', phase: 'paused' });
      return;
    }
    const { left, width } = sheet.getBoundingClientRect();
    const share = (x - left) / width;
    // The edges still turn the page where a picture fills it.
    if (target.matches('.bk-flow img:not([data-inline])') && share > 0.15 && share < 0.85) {
      const { src, alt } = target as HTMLImageElement;
      return show((sheet) => <Picture {...sheet} src={src} words={alt} />);
    }
    // The bars cover some lines of a phone. The first tap only puts them away.
    if (bars && !isWide) return setBars(false);
    if (look.turning === 'scroll') return isWide ? undefined : setBars(true);
    if (share < 0.3) return turn(look.onward ? 1 : -1);
    if (share > 0.7 || isWide) return turn(1);
    setBars(true);
  };

  // ---------- words that are marked ----------
  const rangesOf = useCallback(
    (place: readonly [number, number]) =>
      (view.current?.pieces() ?? []).flatMap(({ start, letters, map }) => {
        if (place[1] <= start || place[0] >= start + letters) return [];
        const [from, to] = [Math.max(0, place[0] - start), Math.min(letters, place[1] - start)];
        return map.range(from, to) ?? [];
      }),
    [],
  );
  useEffect(() => {
    let timer = 0;
    const onSelect = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = getSelection();
        const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
        if (!range || range.collapsed) return setPicked(undefined);
        const all = view.current?.pieces() ?? [];
        const at = (node: Node, inside: number) => {
          const piece = all.find(({ element }) => element.contains(node));
          return piece && piece.start + piece.map.offsetOf(node, inside);
        };
        const words = wordsOf(range);
        const from = at(range.startContainer, range.startOffset);
        const to = at(range.endContainer, range.endOffset);
        setPicked(
          words && from !== undefined && to !== undefined
            ? { words, place: [from, to] }
            : undefined,
        );
      }, 160);
    };
    document.addEventListener('selectionchange', onSelect);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelect);
    };
  }, []);
  // Marked without touching the text.
  useEffect(() => {
    mark(
      'bk-kept',
      book.notes.flatMap(({ place }) => (place ? rangesOf(place) : [])),
    );
  }, [book.notes, rangesOf, pieces]);
  useEffect(() => {
    mark(
      'bk-found',
      hits.flatMap(({ from, to }) => rangesOf([from, to])),
    );
  }, [hits, rangesOf, pieces]);
  useEffect(() => {
    mark('bk-voice', spoken ? rangesOf([spoken.from, spoken.to]) : []);
  }, [spoken, rangesOf, pieces]);
  useEffect(
    () => () => {
      if ('highlights' in CSS)
        for (const name of ['bk-kept', 'bk-found', 'bk-voice']) CSS.highlights.delete(name);
    },
    [],
  );

  const inputOf = ({ words, place }: Picked) => ({
    ...{ day: today(), quote: words, thought: '', place },
    page: pageAt(pages, letters, place[0]),
  });
  const letGo = () => {
    getSelection()?.removeAllRanges();
    setPicked(undefined);
  };
  const keepLine = async (one: Picked) => {
    letGo();
    try {
      say(t('kept'), await addNote(store, book, inputOf(one)));
    } catch (error) {
      failed(error);
    }
  };
  const copy = async ({ words }: Picked) => {
    letGo();
    try {
      await navigator.clipboard.writeText(words);
      toast(t('copied'));
    } catch (error) {
      failed(error);
    }
  };

  const tools: {
    icon?: IconName;
    name: 'contents' | 'search' | 'listen' | 'auto' | 'settings';
    run: () => void;
  }[] = [
    {
      icon: 'list',
      name: 'contents',
      run: () =>
        show((sheet) => (
          <Contents {...{ ...sheet, book, ebook, place }} onJump={(to) => jumpRef.current(to)} />
        )),
    },
    { icon: 'search', name: 'search', run: search },
    { icon: 'music', name: 'listen', run: () => listen(place) },
    {
      icon: 'clock',
      name: 'auto',
      run: () => {
        speaker.current?.stop();
        setBars(false);
        setMode({ kind: 'auto', phase: 'on' });
      },
    },
    {
      name: 'settings',
      run: () => show((sheet) => <ReaderSettingsSheet {...{ ...sheet, language, isWide }} />),
    },
  ];
  const toolbar = (
    <div className="bk-tools">
      {tools.map(({ icon, name, run }) => (
        <button key={name} type="button" onClick={run}>
          {icon ? <Icon name={icon} /> : <i aria-hidden="true">{t('typeSign')}</i>}
          <span>{t(name)}</span>
        </button>
      ))}
    </div>
  );
  // Nothing but the book is here, so the messages of the toolbar show in the pill.
  const { undo } = useDockLabels();
  const [note, setNote] = useState<{ message: string } & ToastOptions>();
  useEffect(
    () =>
      setDockToast(
        (message, options) => setNote({ message, ...options }),
        () => setNote(undefined),
        undo,
      ),
    [undo],
  );
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(setNote, toastTime(note), undefined);
    return () => clearTimeout(timer);
  }, [note]);

  const { lost } = ebook;
  useEffect(() => {
    if (lost) toast(t('lost'));
  }, [lost, t]);

  const isOpen = isWide || bars;
  const isRunning = mode.kind !== 'none';

  return (
    <div
      ref={root}
      className="bk-read bk-open"
      data-wide={isWide || undefined}
      {...paperOf(look)}
      style={styleOf(look, language)}
    >
      <div
        className="bk-sheet"
        {...{ onClick, onPointerDown, onWheel }}
        lang={language || undefined}
      >
        <BookView
          ref={view}
          {...{ ebook, look, label, onTurn }}
          start={place}
          onShown={setShown}
          onPieces={onPieces}
        />
      </div>
      <header className="bk-bar-top" data-open={isOpen || undefined} inert={!isOpen}>
        <BarButton icon="left" label={t('leave')} onClick={leave} />
        <h1>{book.short}</h1>
        {isWide && toolbar}
      </header>
      <footer className="bk-bar-foot" data-open={isOpen || undefined} inert={!isOpen}>
        <Way
          {...{ place, letters }}
          left={
            <Step
              icon="left"
              label={t(byChapters ? 'previousChapter' : 'previous')}
              off={byChapters ? !chapterBeside(-1) : shown.isFirst}
              run={() => (byChapters ? jump(chapterBeside(-1)!.at) : turn(-1, true))}
            />
          }
          right={
            <Step
              icon="right"
              label={t(byChapters ? 'nextChapter' : 'next')}
              off={byChapters && !chapterBeside(1)}
              run={() => (byChapters ? jump(chapterBeside(1)!.at) : turn(1, true))}
            />
          }
          name={(to) =>
            `${chapterAt(to) || book.short} · ${t('page', { page: pageAt(pages, letters, to), pages })}`
          }
          onGo={jump}
        >
          {before !== undefined && (
            <button
              type="button"
              className="bk-back"
              onClick={() => {
                view.current!.go(before);
                setBefore(undefined);
              }}
            >
              {t('back', { page: pageAt(pages, letters, before) })}
            </button>
          )}
        </Way>
        {!isWide && toolbar}
      </footer>
      {picked ? (
        // The words stay marked while a button is pressed.
        <div className="a-pill bk-pill" onPointerDown={(event) => event.preventDefault()}>
          <button type="button" onClick={() => void keepLine(picked)}>
            {t('keep')}
          </button>
          <button
            type="button"
            onClick={() => {
              const start = inputOf(picked);
              letGo();
              show((sheet) => <NoteForm {...sheet} book={book} start={start} />);
            }}
          >
            {t('think')}
          </button>
          <button type="button" onClick={() => void copy(picked)}>
            {t('copy')}
          </button>
          <button
            type="button"
            onClick={() => {
              const [from] = picked.place;
              letGo();
              listen(from);
            }}
          >
            {t('listenHere')}
          </button>
        </div>
      ) : note ? (
        <div className="a-pill bk-pill" key={note.message} role="status">
          <span>{note.message}</span>
          {note.onUndo && (
            <button
              type="button"
              onClick={() => {
                note.onUndo!();
                setNote(undefined);
              }}
            >
              {undo}
            </button>
          )}
        </div>
      ) : isRunning ? (
        <div
          className="a-pill bk-pill"
          role="group"
          aria-label={t(mode.kind === 'voice' ? 'listen' : 'auto')}
        >
          <button
            type="button"
            onClick={() => {
              const isOn = mode.phase === 'on';
              if (mode.kind === 'auto') setMode({ kind: 'auto', phase: isOn ? 'paused' : 'on' });
              else if (isOn) speaker.current!.pause();
              else speaker.current!.resume();
            }}
          >
            {aloud(mode.phase === 'on' ? 'pause' : 'resume')}
          </button>
          {mode.kind === 'voice' ? (
            <button
              type="button"
              aria-label={aloud('rate')}
              onClick={() => settings.set({ rate: nextRate(rate) })}
            >
              {aloud('times', { rate })}
            </button>
          ) : (
            <>
              <button
                type="button"
                aria-label={t('slower')}
                disabled={pace === paces[0]}
                onClick={() => settings.set({ pace: pace - 1 })}
              >
                <Icon name="minus" />
              </button>
              <span aria-live="polite">{t('pace', { pace })}</span>
              <button
                type="button"
                aria-label={t('faster')}
                disabled={pace === paces.at(-1)}
                onClick={() => settings.set({ pace: pace + 1 })}
              >
                <Icon name="plus" />
              </button>
            </>
          )}
          <button type="button" onClick={stop}>
            {aloud('stop')}
          </button>
          {mode.kind === 'auto' && <i className="bk-meter" aria-hidden="true" />}
        </div>
      ) : null}
    </div>
  );
}

const Step = ({
  icon,
  label,
  off = false,
  run,
}: {
  icon: IconName;
  label: string;
  off?: boolean;
  run: () => void;
}) => (
  <button type="button" className="bk-step" aria-label={label} disabled={off} onClick={run}>
    <Icon name={icon} />
  </button>
);

/** The way through the whole book. Dragging says where one would land, and letting go goes there. */
function Way({
  place,
  letters,
  name,
  onGo,
  left,
  right,
  children,
}: {
  place: number;
  letters: number;
  name: (place: number) => string;
  onGo: (place: number) => void;
  left: React.ReactNode;
  right: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations('read');
  const [held, setHeld] = useState<number>();
  const input = useRef<HTMLInputElement>(null);
  const at = held ?? place;
  const go = useRef(onGo);
  go.current = onGo;
  useEffect(() => {
    // React calls its own onChange with every step of a drag. This one comes when it is let go.
    const element = input.current!;
    const onChange = () => {
      setHeld(undefined);
      go.current(Number(element.value));
    };
    element.addEventListener('change', onChange);
    return () => element.removeEventListener('change', onChange);
  }, []);
  const words = useMemo(() => name(at), [name, at]);
  return (
    <div className="bk-way">
      <p data-held={held !== undefined || undefined}>
        {held === undefined && children ? children : <span>{words}</span>}
      </p>
      <div>
        {left}
        <input
          ref={input}
          type="range"
          aria-label={t('way')}
          aria-valuetext={words}
          min={0}
          max={Math.max(1, letters - 1)}
          value={at}
          style={{ '--share': at / letters } as React.CSSProperties}
          onChange={({ target }) => setHeld(Number(target.value))}
        />
        {right}
      </div>
    </div>
  );
}
