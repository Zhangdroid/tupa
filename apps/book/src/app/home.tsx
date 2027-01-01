import { Link, useNavigate } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { HomePage } from '@tupa/app-web/home';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { deviceSettings, known as knownOf } from '@tupa/app-web/reading';
import { SettingsSheet } from '@tupa/app-web/settings';
import {
  Button,
  Chip,
  Grow,
  Ground,
  Headline,
  Icon,
  Menu,
  Progress,
  SearchField,
  usePrefersDark,
} from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useMemo, useRef, useState } from 'react';
import { scriptOf } from '../core/look';
import { greet } from '../core/greeting';
import {
  findBooks,
  inOrderOf,
  orders,
  progress,
  stateOf,
  states,
  type Book,
  type Order,
  type State,
} from '../core/model';
import { BookForm } from './book-form';
import { Cover, travel } from './cover';
import { useGlide } from './glide';
import { useLibrary } from './library';
import { ReadLink } from './read-link';
import { FileButton, useFilePick, useIsAdding } from './shelve';
import { useWords } from './words';

/** What stands in the front, beside the sentence. */
const inFront = 3;
/** Fewer than this are seen at one glance, so nobody has to search. */
const many = 4;
/** What a shelf shows at first. Someone may have hundreds. */
const onShelf = 60;

/** How someone likes their shelf stays as it is on this device. */
const shelfSettings = deviceSettings<{ order: Order }>('tupa.book.shelf', ({ order }) => ({
  order: knownOf(orders, order, 'opened'),
}));

export function Home({ query, only }: { query: string; only: State | undefined }) {
  const t = useTranslations('home');
  const show = useSheets();
  const { books, known } = useLibrary();
  /** Pressing a book changes it instead of opening it. */
  const [isTidying, setTidying] = useState(false);
  const isFront = !query && !only && !isTidying;
  // The first book opens at once. A shelf that flashes by before it would only move the page.
  const isAdding = useIsAdding();
  const wasEmpty = useRef(false);
  const isEmpty = known && (!books.length || (isAdding && wasEmpty.current));
  wasEmpty.current = isEmpty;
  return (
    <HomePage
      title={books.length && !isEmpty ? t('title') : undefined}
      door={isEmpty}
      onSettings={() => show((sheet) => <SettingsSheet {...sheet} />)}
    >
      {books.length && !isEmpty ? (
        <>
          <Grow>{isFront && <Top />}</Grow>
          <Shelf {...{ query, only, isTidying }} onTidy={setTidying} />
        </>
      ) : !known ? (
        <div aria-busy="true" />
      ) : (
        <div className="none">
          <BooksWindow />
          <div data-quiet>
            <h1 className="t-title">{t('empty')}</h1>
            <p>{t('emptyBody')}</p>
            <FileButton variant="primary">{t('open')}</FileButton>
          </div>
        </div>
      )}
    </HomePage>
  );
}

const lit = [1];
/** Books in a lit window of the house. The wall draws them from the shared scene of that name. */
function BooksWindow() {
  const dark = usePrefersDark();
  return (
    <div className="bk-window" aria-hidden="true">
      <Wall dark={dark} lamps={lit} rim={24}>
        <div data-opening>
          <Icon name="books" />
        </div>
      </Wall>
      <Ground light="50%" />
    </div>
  );
}

/** What a friend would say about these books, and the ones that were open last. */
function Top() {
  const t = useTranslations();
  const { books } = useLibrary();
  const { text, values, book } = useMemo(() => greet(books), [books]);
  // A star in a title would end the heavy words.
  const title = String(values.title).replaceAll('*', '');
  return (
    <div className="bk-top">
      <div>
        <Headline as="h2" of={t(`greeting.${text}`, { ...values, title })} lit />
        {book ? (
          <ReadLink book={book} />
        ) : (
          <FileButton variant="primary">{t('home.open')}</FileButton>
        )}
      </div>
      <div>
        <Ground />
        <ul className="bk-front">
          {books.slice(0, inFront).map((one) => (
            <li key={one.id}>
              <BookLink book={one} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** A book opens where it was closed. */
function BookLink({ book, line }: { book: Book; line?: string | undefined }) {
  return (
    <Link className="bk-one" to="/$bookId/read" params={{ bookId: book.id }}>
      <Face book={book} line={line} />
    </Link>
  );
}

function Face({ book, line }: { book: Book; line?: string | undefined }) {
  const words = useWords();
  const place = words.place(book);
  return (
    <>
      <span className="bk-stand">
        <span style={travel(book)}>
          <Cover book={book} />
        </span>
      </span>
      <span className="bk-one-words">
        <b lang={scriptOf(book.title)}>{book.title}</b>
        {line ? <q>{line}</q> : <span>{place}</span>}
        {!line && book.page > 0 && !book.file.done && (
          <Progress value={progress(book)} aria-label={place} />
        )}
      </span>
    </>
  );
}

function Shelf({
  query,
  only,
  isTidying,
  onTidy,
}: {
  query: string;
  only: State | undefined;
  isTidying: boolean;
  onTidy: (next: boolean) => void;
}) {
  const t = useTranslations('home');
  const show = useSheets();
  const navigate = useNavigate();
  const { books } = useLibrary();
  const { pick, input, busy } = useFilePick();
  const [room, setRoom] = useState(onShelf);
  const shelf = useGlide<HTMLUListElement>();
  // Whoever deletes one of the last books does not lose the search under their finger.
  const canSearch = useRef(false);
  canSearch.current ||= books.length >= many;
  const locale = useLocale();
  const { order } = shelfSettings.use();
  const isChosen = Boolean(query || only);
  // The three in the front are left out where the rest follows them. By title they would be missing.
  const isAll = isChosen || isTidying || order !== 'opened';
  const found = useMemo(
    () =>
      findBooks(
        inOrderOf(isAll ? books : books.slice(inFront), order, locale).filter(
          (book) => !only || stateOf(book) === only,
        ),
        query,
      ),
    [books, query, only, order, locale, isAll],
  );
  const look = (next: { q?: string | undefined; only?: State | undefined }) =>
    void navigate({
      ...{ to: '/', search: { q: query || undefined, only, ...next } },
      ...{ replace: true, resetScroll: false, viewTransition: false },
    });
  return (
    <section className="bk-shelf">
      <header>
        <h2 className="t-heading">{t('shelf')}</h2>
        {canSearch.current && (
          <SearchField
            label={t('search')}
            clearLabel={t('clear')}
            value={query}
            onValueChange={(q) => look({ q: q || undefined })}
          />
        )}
        <Chip pressed={isTidying} onPressedChange={onTidy}>
          {t('tidy')}
        </Chip>
        {canSearch.current && (
          <div className="bk-choose">
            <Menu
              aria-label={t('which')}
              items={(['all', ...states] as const).map((value) => ({ value, label: t(value) }))}
              value={only ?? 'all'}
              onValueChange={(next) => look({ only: next === 'all' ? undefined : next })}
            />
            <Menu
              aria-label={t('order')}
              items={orders.map((value) => ({ value, label: t(`by.${value}`) }))}
              value={order}
              onValueChange={(next) => shelfSettings.set({ order: next })}
            />
          </div>
        )}
      </header>
      <Grow>
        {isTidying && <p className="bk-hint">{t('tidyHint')}</p>}
        <ul ref={shelf}>
          {found.slice(0, room).map(({ book, line }) => (
            <li key={book.id}>
              {isTidying ? (
                <button
                  type="button"
                  className="bk-one"
                  onClick={() => show((sheet) => <BookForm {...sheet} book={book} />)}
                >
                  <Face book={book} />
                </button>
              ) : (
                <BookLink book={book} line={line} />
              )}
            </li>
          ))}
          {!isChosen && !isTidying && (
            <li>
              <button type="button" className="bk-one bk-new" disabled={busy} onClick={pick}>
                <span className="bk-stand">
                  <span>
                    <Icon name="plus" />
                  </span>
                </span>
                <span className="bk-one-words">
                  <b>{t('add')}</b>
                  <span>EPUB, TXT</span>
                </span>
              </button>
            </li>
          )}
        </ul>
        {isChosen && !found.length && <p className="bk-hint">{t('nothing')}</p>}
        {found.length > room && (
          <Button onClick={() => setRoom(room + 120)}>
            {t('more', { count: found.length - room })}
          </Button>
        )}
      </Grow>
      {input}
    </section>
  );
}
