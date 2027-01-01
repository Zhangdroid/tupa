import { Link, useNavigate } from '@tanstack/react-router';
import { useArrived } from '@tupa/app-web/records';
import { HomePage, WaitingForRecords } from '@tupa/app-web/home';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { SceneSlot } from '@tupa/app-web/scene';
import { useRecords } from '@tupa/app-web/records';
import { BringButton, NoteSettings } from './bring';
import { today } from '@tupa/app-web/time';
import { Button, Checkbox, Grow, Icon, SearchField } from '@tupa/controls';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { findNotes, groupNotes, nearTrip, type Near } from '../core/model';
import { currentNotes, itemsOf, tick, type Item } from '../core/open';
import { saveNote } from '../core/actions';
import { useApps } from '@tupa/app-web/apps';
import { placeOf, useLibrary } from './library';
import { TripPicture } from './pictures';
import { Tile } from './tile';
import { useGlide } from './glide';
import { useShowMade } from './made';
import { keepTyping } from './typed';
import { useWords } from './words';

export interface Look {
  q?: string | undefined;
}
/** So many stand in the card of the trip. The others are on the wall. */
const beside = 3;
/** What is open in the others stands next to the card, under their names. */
const besideIt = ({ notes }: Near) => notes.filter(({ open }) => !open).slice(0, beside);
/** A wall of thousands is drawn as far as someone has scrolled. */
const step = 60;

export function Home({ look }: { look: Look }) {
  const t = useTranslations();
  const navigate = useNavigate();
  const words = useWords();
  const { notes, trips, things } = useLibrary();
  const known = useArrived(notes.length > 0);
  // Typing stays quick with thousands of notes.
  const late = useDeferredValue(look);
  const day = today();
  const near = useMemo(
    () => nearTrip(notes, trips, ({ timeZone }) => today(timeZone)),
    [notes, trips, day],
  );
  const isNarrow = Boolean(late.q);
  const groups = useMemo(() => {
    const above = new Set(near && besideIt(near).map(({ id }) => id));
    // Whoever looks for “trip” means every note with one in it.
    const nameOf = (id: string) => {
      const thing = things.get(id);
      return thing && `${thing.title} ${words.kind(thing)}`;
    };
    const some = findNotes(notes, late.q ?? '', nameOf);
    // What stands beside the trip is not repeated below it.
    return groupNotes(
      isNarrow ? some : some.filter((note) => !above.has(note.id)),
      day,
      words.dayOf,
    );
  }, [notes, things, near, late, isNarrow, day, words]);
  const [drawn, setDrawn] = useState(step);
  const wall = useGlide(groups);
  useShowMade(groups);
  const end = useRef<HTMLDivElement>(null);
  const count = groups.reduce((sum, { notes }) => sum + notes.length, 0);
  useEffect(() => {
    if (drawn >= count) return;
    const watch = new IntersectionObserver(
      ([entry]) => entry!.isIntersecting && setDrawn((n) => n + step),
      { rootMargin: '900px' },
    );
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, [drawn, count]);
  // After a search the pages glide down first, then what stands above them is there again.
  const [hasSearched, setSearched] = useState(false);
  const search = (q: string) => {
    setSearched(true);
    void navigate({
      to: '/',
      search: { q: q || undefined },
      ...{ replace: true, resetScroll: false, viewTransition: false },
    });
  };

  let left = drawn;
  return (
    <HomePage
      title={notes.length ? t('home.title') : undefined}
      door={!notes.length && known}
      settings={NoteSettings}
    >
      {notes.length ? (
        <>
          <div className="n-search">
            <SearchField
              label={t('wall.search')}
              clearLabel={t('wall.clear')}
              value={look.q ?? ''}
              onValueChange={search}
            />
          </div>
          {/* Whoever searches wants what is found, right below the field. */}
          {!isNarrow && (
            <div
              className="n-top"
              data-near={near ? '' : undefined}
              data-back={hasSearched ? '' : undefined}
            >
              <Open near={near} />
              {near && <NearCard near={near} />}
            </div>
          )}
          <div className="n-wall" ref={wall}>
            {groups.map(({ key, notes }) => {
              if (left <= 0) return null;
              const some = notes.slice(0, left);
              left -= notes.length;
              return (
                <section key={key} data-group={key}>
                  {key !== 'first' && (
                    <h2 className="t-heading">
                      {/^\d+$/.test(key) ? key : t(`wall.group.${key as 'year'}`)}
                    </h2>
                  )}
                  <div className="n-tiles">
                    {some.map((note) => (
                      <Tile key={note.id} note={note} q={late.q} />
                    ))}
                  </div>
                </section>
              );
            })}
            {!count && isNarrow && <Empty title={t('wall.nothing')} body={t('wall.nothingBody')} />}
            <div ref={end} />
          </div>
        </>
      ) : !known ? (
        <WaitingForRecords />
      ) : (
        <div className="none">
          <SceneSlot scene="arch" />
          <div data-quiet>
            <h1 className="t-title">{t('home.empty')}</h1>
            <p>{t('home.emptyBody')}</p>
            <div className="n-begin">
              <Button
                variant="primary"
                onClick={() => {
                  keepTyping();
                  void navigate({ to: '/$noteId', params: { noteId: 'new' } });
                }}
              >
                {t('nav.add')}
              </Button>
              <BringButton />
            </div>
          </div>
        </div>
      )}
    </HomePage>
  );
}

/** So many lines stand below the sentence before someone asks for all of them. */
const first = 3;

/** What is still open in the notes that matter now, under the name of each note, to be ticked off right here. */
function Open({ near }: { near: Near | undefined }) {
  const t = useTranslations('home');
  const store = useRecords();
  const { notes, trips } = useLibrary();
  const day = today();
  const current = useMemo(() => {
    const ahead = new Set(near?.notes.map(({ id }) => id));
    // The trip that is near comes first.
    return currentNotes(notes, trips, Date.now(), day).toSorted(
      (a, b) => Number(ahead.has(b.id)) - Number(ahead.has(a.id)),
    );
  }, [notes, trips, near, day]);
  // A tick changes a note, which would bring it to the front under the finger.
  const [order] = useState(() => current.map(({ id }) => id));
  const items = current
    .toSorted((a, b) => (order.indexOf(a.id) + 1 || 1e9) - (order.indexOf(b.id) + 1 || 1e9))
    .flatMap(itemsOf)
    .filter(({ words }) => words);
  const keyOf = ({ note, index, words }: Item) => `${note.id} ${index} ${words}`;
  // A line that was ticked here stays where it is for as long as the page is open.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [isWhole, setWhole] = useState(false);
  const open = items.filter(({ done }) => !done).length;
  const all = items.filter((item) => !item.done || ticked.has(keyOf(item)));
  const lines = isWhole ? all : all.slice(0, first);
  const b = (words: ReactNode) => <b>{words}</b>;
  return (
    <div className="n-now">
      <p className="t-title n-greeting">
        {open ? t.rich('open', { b, count: open }) : t.rich('count', { b, count: notes.length })}
      </p>
      {all.length > 0 && (
        <Grow>
          {[...Map.groupBy(lines, ({ note }) => note.id)].map(([id, some]) => (
            <section key={id}>
              <h2>
                <Link to="/$noteId" params={{ noteId: id }}>
                  {some[0]!.note.title}
                </Link>
              </h2>
              <ul>
                {some.map((item) => (
                  <li key={keyOf(item)}>
                    <Checkbox
                      strike
                      checked={item.done}
                      onCheckedChange={(done) => {
                        setTicked(new Set([...ticked, keyOf(item)]));
                        const { note } = item;
                        void saveNote(store, note, {
                          title: note.named ? note.title : '',
                          content: tick(note.content, item.index, done),
                        });
                      }}
                    >
                      {item.words}
                    </Checkbox>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {(isWhole || all.length > lines.length) && (
            <button
              type="button"
              className="n-more"
              aria-expanded={isWhole}
              onClick={() => setWhole(!isWhole)}
            >
              {isWhole ? t('less') : t('more', { count: all.length - lines.length })}
              <Icon name="down" />
            </button>
          )}
        </Grow>
      )}
    </div>
  );
}

/** The trip that is near, with the notes about it. */
function NearCard({ near }: { near: Near }) {
  const { trip } = near;
  const words = useWords();
  const apps = useApps();
  return (
    <section className="n-near" data-theme="dark">
      <TripPicture trip={trip} large />
      <a className="n-near-trip" href={placeOf(trip, apps)}>
        <small>
          {[words.phase(trip), words.range(trip.from, trip.to)].filter(Boolean).join(' · ')}
        </small>
        <b>{trip.title}</b>
      </a>
      <ul>
        {besideIt(near).map((note) => (
          <li key={note.id}>
            <Link to="/$noteId" params={{ noteId: note.id }}>
              <Icon name="notebook" />
              <b>{note.title}</b>
              <Icon name="right" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
