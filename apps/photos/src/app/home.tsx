import { Link, Outlet, useMatch, useNavigate, useRouter } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { HomePage } from '@tupa/app-web/home';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useSmall, useOriginal } from '@tupa/app-web/photo/small';
import { useSnapshot } from '@tupa/app-web/records';
import { SceneSlot } from '@tupa/app-web/scene';
import { SettingsSheet } from '@tupa/app-web/settings';
import { daysBetween, today } from '@tupa/app-web/time';
import { UploadPanel } from '@tupa/app-web/uploads/panel';
import { useUploadWords } from '@tupa/app-web/uploads/words';
import { Button, Grow, Icon, Progress, SearchField, Segmented, toast } from '@tupa/controls';
import { useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { chaptersOf, greet, tripOf, type Greeting } from '../core/chapters';
import type { Photo, Trip } from '../core/model';
import { find, known as textFrom, namesOf } from '../core/search';
import { useAddPhotos } from './add';
import { AlbumHead, Albums, Head } from './albums';
import { ChaptersSheet } from './chapters-sheet';
import { useChoosing } from './choosing';
import { useLibrary } from './library';
import { Order } from './order';
import { SeveralBar } from './several';
import { PhotoWall, type WallHandle } from './wall';
import { useWords } from './words';

export type Show = 'albums' | 'favorites' | 'films' | 'unplaced';
export interface Look {
  show?: Show | undefined;
  /** The one that is open, among the albums. */
  album?: string | undefined;
  q?: string | undefined;
}

/** The photos that fit the choice above the wall. A photo that is open is one of these. */
function useShown({ show, album, q = '' }: Look) {
  const { photos, trips, albums, placeOf } = useLibrary();
  const words = useWords();
  const textOf = useMemo(() => {
    // Thousands of photos share a few months.
    const months = new Map<string, string>();
    const monthOf = (day: string) => {
      const key = day.slice(0, 7);
      if (!months.has(key)) months.set(key, `${words.month(day)}\n${words.monthOnly(day)}`);
      return months.get(key);
    };
    return textFrom((photo: Photo) => [
      photo.caption,
      placeOf(photo),
      monthOf(photo.day),
      photo.day.slice(0, 4),
      ...namesOf(tripOf(photo, trips)),
    ]);
  }, [trips, placeOf, words]);
  return useMemo(() => {
    const all = album ? (albums.find(({ id }) => id === album)?.photos ?? []) : photos;
    const some = all.filter((photo) =>
      show === 'favorites'
        ? photo.favorite
        : show === 'films'
          ? photo.isFilm
          : show === 'unplaced'
            ? !photo.place
            : true,
    );
    return find(some, q, textOf);
  }, [photos, albums, textOf, show, album, q]);
}

export function Home({ look }: { look: Look }) {
  const t = useTranslations();
  const show = useSheets();
  const navigate = useNavigate();
  const { photos, trips, albums, known, fresh } = useLibrary();
  const { chosen, target, start, stop } = useChoosing();
  const isOpen = useMatch({ from: '/_wall/$photoId', shouldThrow: false });
  const wall = useRef<WallHandle>(null);
  // Typing stays quick with thousands of photos.
  const late = useDeferredValue(look);
  const shown = useShown(late);
  const chapters = useMemo(
    () =>
      // An album is one thing, whatever its photos were taken at.
      late.album
        ? shown.length
          ? [{ key: 'album', from: shown.at(-1)!.day, to: shown[0]!.day, photos: shown }]
          : []
        : chaptersOf(shown, trips, fresh, !!(late.show || late.q)),
    [shown, trips, fresh, late],
  );
  const order = useMemo(() => chapters.flatMap(({ photos }) => photos), [chapters]);
  // The button stays while a search leaves less, so that nothing beside it moves.
  const isLong = useMemo(() => chaptersOf(photos, trips, fresh).length > 3, [photos, trips, fresh]);
  const hasFilms = photos.some(({ isFilm }) => isFilm);
  const add = useAddPhotos();
  const album = look.album ? albums.find(({ id }) => id === look.album) : undefined;
  const isList = look.show === 'albums' && !look.album;
  // The list of albums has nothing to choose, and the photos of another page are out of sight.
  useEffect(() => {
    if (isList) stop();
  }, [isList, stop]);
  const change = (next: Look) =>
    void navigate({
      to: '/',
      search: { show: next.show, album: next.album, q: next.q || undefined },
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
              <div className="ph-tools">
                <Segmented
                  aria-label={t('wall.show')}
                  surface="bar"
                  value={look.show === 'unplaced' ? '' : (look.show ?? 'all')}
                  onValueChange={(value) =>
                    change({ q: look.q, show: value === 'all' || !value ? undefined : value })
                  }
                  items={[
                    { value: 'all', label: t('wall.all') },
                    { value: 'favorites', label: t('wall.favorites') },
                    { value: 'albums', label: t('wall.albums') },
                    ...(hasFilms ? [{ value: 'films' as const, label: t('wall.films') }] : []),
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
                <Button
                  aria-label={t('choose.start')}
                  aria-pressed={!!chosen}
                  disabled={isList}
                  onClick={() => (chosen ? stop() : start())}
                >
                  <Icon name="check" />
                  <span className="ph-word">{t('choose.start')}</span>
                </Button>
              </div>
              <Sending />
              {/* Someone who looks for something sees what was found, right below the choice. */}
              <Grow>{!look.show && !look.q && !target && <Top />}</Grow>
              {look.show === 'unplaced' && (
                // The map leads here.
                <Head
                  title={t('wall.unplaced')}
                  facts={[t('wall.photos', { count: order.length })]}
                  back={t('photo.all')}
                  onBack={() => change({})}
                />
              )}
              {album && <AlbumHead key={album.id} album={album} />}
              {isList ? (
                <AlbumList q={late.q} />
              ) : chapters.length ? (
                // Another album is another wall. Within one, the photos glide.
                <PhotoWall key={`wall ${late.album ?? ''}`} ref={wall} chapters={chapters} />
              ) : (
                <Nothing look={late} />
              )}
              {chosen && !isList && !isOpen && (
                <SeveralBar
                  album={album}
                  shown={order}
                  onFilled={(id) => change({ show: 'albums', album: id })}
                />
              )}
            </>
          ) : !known ? (
            <Arriving />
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

const titleOf = textFrom(({ title }: { title: string }) => [title]);

function AlbumList({ q = '' }: { q?: string | undefined }) {
  const t = useTranslations();
  const { albums } = useLibrary();
  const { start } = useChoosing();
  const navigate = useNavigate();
  const found = useMemo(() => find(albums, q, titleOf), [albums, q]);
  if (found.length) return <Albums albums={found} />;
  if (q) return <Empty title={t('wall.nothing')} body={t('album.nothing')} />;
  return (
    <Empty
      title={t('album.none')}
      body={t('album.noneBody')}
      action={t('album.first')}
      onAction={() => {
        start();
        void navigate({ to: '/', search: {}, resetScroll: false, viewTransition: false });
      }}
    />
  );
}

/** The first time on a device. A short wait says nothing, since words that flash by only disturb. */
function Arriving() {
  const t = useTranslations('home');
  const { arriving } = useSnapshot();
  return (
    <div className="ph-arriving" aria-busy="true">
      {arriving !== undefined && (
        <div className="arrive">
          <p>{t('arriving')}</p>
          <Progress aria-label={t('arriving')} value={arriving} />
        </div>
      )}
    </div>
  );
}

function Nothing({ look }: { look: Look }) {
  const t = useTranslations('wall');
  if (look.album && !look.q) return <Empty title={t('albumGone')} />;
  if (look.q) return <Empty title={t('nothing')} body={t('nothingBody')} />;
  if (look.show === 'unplaced') return <Empty title={t('allPlaced')} />;
  if (look.show === 'films') return <Empty title={t('noFilms')} />;
  return <Empty title={t('noFavorites')} body={t('noFavoritesBody')} />;
}

/** The first day of a trip is day 1. */
const dayOf = ({ from, timeZone }: Trip) => daysBetween(from, today(timeZone)) + 1;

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
  const greeting = useMemo(() => greet(photos, trips, today(), today), [photos, trips]);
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
