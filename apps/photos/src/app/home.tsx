import { Link, Outlet, useMatch, useNavigate, useRouter } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { HomePage } from '@tupa/app-web/home';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useSmall, useOriginal } from '@tupa/app-web/photo/small';
import { SceneSlot } from '@tupa/app-web/scene';
import { SettingsSheet } from '@tupa/app-web/settings';
import { today } from '@tupa/app-web/time';
import { UploadPanel } from '@tupa/app-web/uploads/panel';
import { useUploadWords } from '@tupa/app-web/uploads/words';
import { Button, Icon, SearchField, Segmented, toast } from '@tupa/controls';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { chaptersOf, greet, tripOf, type Greeting } from '../core/chapters';
import type { Trip } from '../core/model';
import { find, namesOf } from '../core/search';
import { useAddPhotos } from './add';
import { ChaptersSheet } from './chapters-sheet';
import { useLibrary } from './library';
import { Order } from './order';
import { PhotoWall, type WallHandle } from './wall';
import { useWords } from './words';

export type Show = 'favorites' | 'films' | 'unplaced';
export interface Look {
  show?: Show | undefined;
  q?: string | undefined;
}

/** The photos that fit the choice above the wall. A photo that is open is one of these. */
function useShown({ show, q = '' }: Look) {
  const { photos, trips, placeOf } = useLibrary();
  const words = useWords();
  return useMemo(() => {
    const some = photos.filter((photo) =>
      show === 'favorites'
        ? photo.favorite
        : show === 'films'
          ? photo.isFilm
          : show === 'unplaced'
            ? !photo.place
            : true,
    );
    return find(some, q, (photo) => [
      photo.caption,
      placeOf(photo),
      words.month(photo.day),
      words.monthOnly(photo.day),
      photo.day.slice(0, 4),
      ...namesOf(tripOf(photo, trips)),
    ]);
  }, [photos, trips, placeOf, words, show, q]);
}

export function Home({ look }: { look: Look }) {
  const t = useTranslations();
  const show = useSheets();
  const navigate = useNavigate();
  const { photos, trips, known, fresh } = useLibrary();
  const isOpen = useMatch({ from: '/_wall/$photoId', shouldThrow: false });
  const wall = useRef<WallHandle>(null);
  // Typing stays quick with thousands of photos.
  const late = useDeferredValue(look);
  const shown = useShown(late);
  const chapters = useMemo(
    () => chaptersOf(shown, trips, fresh, !!(late.show || late.q)),
    [shown, trips, fresh, late],
  );
  const order = useMemo(() => chapters.flatMap(({ photos }) => photos), [chapters]);
  // The button stays while a search leaves less, so that nothing beside it moves.
  const isLong = useMemo(() => chaptersOf(photos, trips, fresh).length > 3, [photos, trips, fresh]);
  const [wasUnplaced, setUnplaced] = useState(false);
  if (look.show === 'unplaced' && !wasUnplaced) setUnplaced(true);
  const hasFilms = photos.some(({ isFilm }) => isFilm);
  const add = useAddPhotos();
  const change = (next: Look) =>
    void navigate({
      to: '/',
      search: { show: next.show, q: next.q || undefined },
      ...{ replace: true, resetScroll: false, viewTransition: false },
    });

  return (
    <Order value={{ order, reveal: (id) => wall.current?.reveal(id) }}>
      <div className="ph-home" inert={!!isOpen}>
        <HomePage
          title={photos.length && !isOpen ? t('home.title') : undefined}
          door={known && !photos.length}
          onSettings={() => show((sheet) => <SettingsSheet {...sheet} />)}
        >
          {photos.length ? (
            <>
              <Top />
              <Sending />
              <div className="ph-tools">
                <Segmented
                  aria-label={t('wall.show')}
                  surface="bar"
                  value={look.show ?? 'all'}
                  onValueChange={(value) =>
                    change({ ...look, show: value === 'all' ? undefined : value })
                  }
                  items={[
                    { value: 'all', label: t('wall.all') },
                    { value: 'favorites', label: t('wall.favorites') },
                    ...(hasFilms ? [{ value: 'films' as const, label: t('wall.films') }] : []),
                    // The map leads here. It stays for the visit, so that the others don't move.
                    ...(wasUnplaced
                      ? [{ value: 'unplaced' as const, label: t('wall.unplaced') }]
                      : []),
                  ]}
                />
                <SearchField
                  label={t('wall.search')}
                  clearLabel={t('wall.clear')}
                  value={look.q ?? ''}
                  onValueChange={(q) => change({ ...look, q })}
                />
                {isLong && (
                  <Button
                    disabled={chapters.length < 2}
                    aria-label={t('wall.chapters')}
                    onClick={() =>
                      show((sheet) => (
                        <ChaptersSheet
                          {...sheet}
                          chapters={chapters}
                          onPick={(key) => wall.current?.show(key)}
                        />
                      ))
                    }
                  >
                    <Icon name="calendar" />
                    <span className="ph-word">{t('wall.chapters')}</span>
                  </Button>
                )}
                {photos.some((photo) => photo.place) && <ToPlaces />}
              </div>
              {chapters.length ? (
                <PhotoWall ref={wall} chapters={chapters} />
              ) : (
                <Nothing look={late} />
              )}
            </>
          ) : !known ? (
            <div aria-busy="true" />
          ) : (
            <div className="none">
              <SceneSlot scene="arch" />
              <div data-quiet>
                <h1 className="t-title">{t('home.empty')}</h1>
                <p>{t('home.emptyBody')}</p>
                <Sending />
                <Button
                  variant="primary"
                  onClick={() => add.pick(() => toast(t('common.saveFailed')))}
                >
                  {t('nav.add')}
                </Button>
              </div>
            </div>
          )}
        </HomePage>
      </div>
      <Outlet />
    </Order>
  );
}

const Sending = () => {
  const { text, bytes } = useUploadWords();
  const { add } = useAddPhotos();
  return <UploadPanel text={text} bytes={bytes} onDrop={(files) => void add(files)} />;
};

function Nothing({ look }: { look: Look }) {
  const t = useTranslations('wall');
  if (look.q) return <Empty title={t('nothing')} body={t('nothingBody')} />;
  if (look.show === 'unplaced') return <Empty title={t('allPlaced')} />;
  if (look.show === 'films') return <Empty title={t('noFilms')} />;
  return <Empty title={t('noFavorites')} body={t('noFavoritesBody')} />;
}

/** The first day of a trip is day 1. */
const dayOf = ({ from }: Trip) => (Date.parse(today()) - Date.parse(from)) / 86_400_000 + 1;

function ToPlaces() {
  const t = useTranslations('wall');
  const { buildLocation, navigate } = useRouter();
  return (
    <Button
      href={buildLocation({ to: '/places' }).publicHref}
      aria-label={t('places')}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void navigate({ to: '/places' });
      }}
    >
      <Icon name="pin" />
      <span className="ph-word">{t('places')}</span>
    </Button>
  );
}

/** What a friend would say about the photos, and the one that is worth a second look today. */
function Top() {
  const t = useTranslations();
  const { photos, trips } = useLibrary();
  const greeting = useMemo(() => greet(photos, trips, today()), [photos, trips]);
  if (!greeting) return null;
  const { now, memory } = greeting;
  const b = (words: React.ReactNode) => <b>{words}</b>;
  const [place, ...more] = 'trip' in now ? now.trip.places : [];
  return (
    <div className="ph-top" data-memory={!!memory || undefined}>
      <div>
        <p className="t-title ph-greeting">
          {'trip' in now
            ? place?.name && !more.length
              ? t.rich('home.place', {
                  b,
                  place: place.name,
                  day: dayOf(now.trip),
                  count: now.count,
                })
              : t.rich('home.trip', {
                  b,
                  trip: now.trip.title,
                  day: dayOf(now.trip),
                  count: now.count,
                })
            : t.rich('home.count', { b, count: now.count, year: now.since })}
        </p>
      </div>
      {memory && <Memory memory={memory} />}
    </div>
  );
}

function Memory({ memory }: { memory: NonNullable<Greeting['memory']> }) {
  const t = useTranslations();
  const words = useWords();
  const { placeOf } = useLibrary();
  const { photo, count } = memory;
  const small = useSmall(photo);
  const large = useOriginal(photo);
  const title =
    memory.kind === 'trip'
      ? memory.trip.title
      : photo.caption || placeOf(photo) || words.day(photo.day);
  const facts = [
    memory.kind === 'trip'
      ? words.range(memory.trip.from, memory.trip.to)
      : title !== placeOf(photo) && placeOf(photo),
    count > 1 && t('wall.photos', { count }),
  ].filter(Boolean);
  return (
    <Link
      to="/$photoId"
      params={{ photoId: photo.id }}
      resetScroll={false}
      viewTransition={false}
      className="ph-memory"
      data-theme="dark"
    >
      {small && <img src={small.url} alt="" />}
      {large && <img src={large} alt="" className="ph-sharp" />}
      <span>
        <small>
          {memory.kind === 'trip'
            ? t('home.last')
            : t(memory.kind === 'day' ? 'home.years' : 'home.week', { years: memory.years })}
        </small>
        <b>{title}</b>
        {facts.length > 0 && <small>{facts.join(' · ')}</small>}
      </span>
    </Link>
  );
}
