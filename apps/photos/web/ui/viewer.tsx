import { useNavigate, useRouter } from '@tanstack/react-router';
import { backToApp, stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useDarkRoom } from '@tupa/app-web/photo';
import { useOriginal, useSmall } from '@tupa/app-web/photo/small';
import { useRecords } from '@tupa/app-web/records';
import { calm, Icon, IconButton, toast } from '@tupa/controls';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { removePhotos, setFavorite } from '../core/actions';
import { tripOf } from '../core/chapters';
import type { Photo } from '../core/model';
import { EditSheet } from './edit-sheet';
import { useLibrary } from './library';
import { useOrder } from './order';
import { canShare } from './files';
import { useGestures } from './gestures';
import type { Look } from './home';
import { useFiles } from './several';
import { AlbumSheet } from './several-sheets';
import { useWords } from './words';

const quick = { duration: 340, easing: 'cubic-bezier(0.22, 0.9, 0.3, 1)' };
const tileOf = (id: string) => document.querySelector<HTMLElement>(`[data-tile="${id}"]`);

/** One photo as a whole, in the dark. It comes from its place on the wall and goes back there. */
export function Viewer({ id, look }: { id: string; look: Look }) {
  const t = useTranslations('photo');
  const words = useTranslations();
  const { photos, known: isLoaded } = useLibrary();
  const { order, reveal } = useOrder();
  const navigate = useNavigate();
  const router = useRouter();
  const room = useRef<HTMLDivElement>(null);
  const known = photos.find((one) => one.id === id);
  // Someone may open a link to a photo that the present choice leaves out.
  const list = order.some((one) => one.id === id) ? order : known ? [known] : [];
  const at = list.findIndex((one) => one.id === id);
  // Only the viewer is dark. The wall behind it must keep its own colors
  // throughout the flight, including the first and last visible frames.
  const surface = { ref: room, className: 'ph-room', tabIndex: -1, 'data-theme': 'dark' };

  const goHome = useCallback(() => {
    const isBack = (href: string) => {
      const { pathname } = new URL(href, location.origin);
      return /\/(places\/?)?$/.test(pathname);
    };
    if (stepBack(router, isBack)) return;
    void navigate({ to: '/', search: look, resetScroll: false, viewTransition: false });
  }, [router, navigate, look]);

  const leaving = useRef(false);
  const close = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    reveal(id);
    // The wall needs a moment to put the photo there again.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const viewer = room.current;
    if (!viewer) return;
    const shown = viewer.querySelector<HTMLElement>('[data-now] .ph-frame');
    const tile = tileOf(id);
    viewer.dataset.leaving = '';
    const flying = shown && tile && tile.offsetWidth > 0 && !calm();
    if (!flying) viewer.dataset.fade = '';
    // Wait for both parts, even when the tile is missing or motion is reduced.
    const flight = flying ? fly(shown, tile, 'back') : undefined;
    const fade = viewer.getAnimations().map((animation) => animation.finished.catch(() => {}));
    await Promise.all([flight, ...fade]);
    if (room.current === viewer) goHome();
  }, [id, reveal, goHome]);

  const go = useCallback(
    (step: number) => {
      const next = list[at + step];
      // The step before may still be on its way when someone closes the photo.
      if (!next || leaving.current) return;
      void navigate({
        to: '/$photoId',
        params: { photoId: next.id },
        search: look,
        ...{ replace: true, resetScroll: false, viewTransition: false },
      });
    },
    [list, at, navigate, look],
  );

  // It starts where it hung on the wall.
  useLayoutEffect(() => {
    const shown = room.current?.querySelector<HTMLElement>('[data-now] .ph-frame');
    const tile = tileOf(id);
    if (shown && tile && !calm()) void fly(shown, tile, 'here');
    // Only when it opens. The next photo comes from the side.
  }, []);
  useEffect(() => {
    // Someone who can't see the wall below would still scroll it.
    const { style } = document.documentElement;
    const before = style.overflow;
    style.overflow = 'hidden';
    room.current?.focus({ preventScroll: true });
    return () => void (style.overflow = before);
  }, []);

  const { bind, track } = useGestures({
    id,
    hasPrevious: at > 0,
    hasNext: at < list.length - 1,
    onStep: go,
    onClose: () => void close(),
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || event.metaKey || event.ctrlKey) return;
      if (event.key === 'Escape') void close();
      else if (event.key === 'ArrowLeft') track.step(-1);
      else if (event.key === 'ArrowRight') track.step(1);
      else return;
      event.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close, track]);

  // On a new device it only arrives with the first sync.
  if (!known && !isLoaded)
    return (
      <div {...surface} aria-busy="true">
        <div className="ph-bar">
          <IconButton
            variant="ghost"
            icon="close"
            label={words('common.close')}
            onClick={() => void close()}
          />
        </div>
      </div>
    );
  if (!known)
    return (
      <div {...surface}>
        <div className="ph-gone">
          <Empty
            title={t('gone')}
            body={t('goneBody')}
            action={t('all')}
            onAction={() => void close()}
          />
        </div>
      </div>
    );
  return (
    <div {...surface} role="group" aria-label={t('photo')}>
      <Bar
        photo={known}
        onClose={() => backToApp(router) || void close()}
        onRestored={(id) => {
          // The photo comes back into sight, wherever someone has gone in the meantime.
          if (room.current)
            void navigate({
              to: '/$photoId',
              params: { photoId: id },
              search: look,
              ...{ replace: true, resetScroll: false, viewTransition: false },
            });
          else requestAnimationFrame(() => reveal(id));
        }}
        onRemoved={() => (at < list.length - 1 ? go(1) : at > 0 ? go(-1) : goHome())}
      />
      <div className="ph-stage" {...bind}>
        <div className="ph-track" ref={track.ref}>
          {list.slice(Math.max(0, at - 1), at + 2).map((photo) => (
            <Slide key={photo.id} photo={photo} offset={list.indexOf(photo) - at} />
          ))}
        </div>
      </div>
      {at > 0 && (
        <IconButton
          className="ph-previous"
          variant="ghost"
          icon="left"
          label={t('previous')}
          onClick={() => track.step(-1)}
        />
      )}
      {at < list.length - 1 && (
        <IconButton
          className="ph-next"
          variant="ghost"
          icon="right"
          label={t('next')}
          onClick={() => track.step(1)}
        />
      )}
      <Facts photo={known} />
    </div>
  );
}

/** Moves a photo between its place on the wall and its place in the room. */
function fly(shown: HTMLElement, tile: HTMLElement, way: 'here' | 'back') {
  // On a quick reversal or after zooming, keep the current visual pose,
  // but measure the destination from the untransformed frame.
  const here = { transform: 'none', clipPath: 'inset(0px 0px round 0px)' };
  const now = getComputedStyle(shown);
  const pose = {
    transform: now.transform,
    clipPath: now.clipPath === 'none' ? here.clipPath : now.clipPath,
  };
  if (way === 'back') {
    shown.style.transition = 'none';
    shown.style.transform = '';
    for (const animation of shown.getAnimations()) animation.cancel();
  }
  const [a, b] = [tile.getBoundingClientRect(), shown.getBoundingClientRect()];
  if (!a.width || !b.width) return Promise.resolve();
  // The tile may show a part only, so the photo covers it as it would there.
  const scale = Math.max(a.width / b.width, a.height / b.height);
  const [cutX, cutY] = [(b.width - a.width / scale) / 2, (b.height - a.height / scale) / 2];
  const x = a.left + a.width / 2 - (b.left + b.width / 2);
  const y = a.top + a.height / 2 - (b.top + b.height / 2);
  const wall = {
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath: `inset(${cutY}px ${cutX}px round 6px)`,
  };
  const from = way === 'here' ? wall : pose;
  tile.style.visibility = 'hidden';
  const move = shown.animate([from, way === 'here' ? here : wall], { ...quick, fill: 'both' });
  return move.finished
    .catch(() => {})
    .then(() => {
      // A reversed flight owns the tile until it lands.
      if (way === 'back' || !shown.getAnimations().some((other) => other !== move))
        tile.style.visibility = '';
      if (way === 'here') move.cancel();
    });
}

function Slide({ photo, offset }: { photo: Photo; offset: number }) {
  const t = useTranslations('photo');
  const words = useWords();
  const small = useSmall(photo);
  const [renewal, renew] = useState(0);
  const resume = useRef<{ time: number; playing: boolean; at: number } | null>(null);
  const large = useOriginal(photo.isFilm && offset !== 0 ? undefined : photo, renewal);
  const [isSharp, setSharp] = useState(false);
  const ratio = photo.ratio ?? small?.ratio ?? 1.5;
  const isNow = offset === 0;
  const film = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!isNow) film.current?.pause();
  }, [isNow]);
  return (
    <div
      className="ph-slide"
      style={{ left: `${offset * 100}%`, '--ratio': ratio } as React.CSSProperties}
      data-now={isNow || undefined}
      aria-hidden={!isNow}
    >
      <div className="ph-frame">
        {small && <img src={small.url} alt="" draggable={false} />}
        {large && photo.isFilm && (
          <video
            ref={film}
            src={large}
            preload="metadata"
            poster={small?.url}
            onError={({ currentTarget: video }) => {
              if (
                !isNow ||
                !large.includes('/download/') ||
                Date.now() - (resume.current?.at ?? 0) < 30_000
              )
                return;
              resume.current = { time: video.currentTime, playing: !video.paused, at: Date.now() };
              renew((value) => value + 1);
            }}
            onLoadedMetadata={({ currentTarget: video }) => {
              if (!resume.current) return;
              video.currentTime = resume.current.time;
              if (resume.current.playing) void video.play().catch(() => {});
              resume.current = null;
            }}
            controls={isNow}
            playsInline
            aria-label={words.name(photo)}
          />
        )}
        {large && !photo.isFilm && (
          <img
            src={large}
            alt={isNow ? words.name(photo) : ''}
            draggable={false}
            className="ph-sharp"
            data-ready={isSharp || undefined}
            onLoad={() => setSharp(true)}
          />
        )}
        {large === null && !small && (
          <p>
            <Icon name={photo.isFilm ? 'film' : 'photo'} />
            {t('away')}
          </p>
        )}
      </div>
    </div>
  );
}

// Sheets are kept for undo after they slide away. Only an actually open
// dialog needs the dark stage, and never beyond the lifetime of the viewer.
function PhotoSheets() {
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const read = () => setOpen(Boolean(document.querySelector('dialog[open]')));
    const changes = new MutationObserver(read);
    changes.observe(document.body, { subtree: true, attributeFilter: ['open'] });
    read();
    return () => changes.disconnect();
  }, []);
  return open ? <DarkStage /> : null;
}

function DarkStage() {
  useDarkRoom();
  return null;
}

function Bar({
  photo,
  onClose,
  onRemoved,
  onRestored,
}: {
  photo: Photo;
  onClose: () => void;
  onRemoved: () => void;
  onRestored: (id: string) => void;
}) {
  const t = useTranslations();
  const store = useRecords();
  const show = useSheets();
  const files = useFiles();
  const failed = () => toast(t('common.saveFailed'));
  const remove = async () => {
    onRemoved();
    const undo = await removePhotos(store, [photo]);
    toast(t('common.deleted'), {
      onUndo: () => void undo().then(() => onRestored(photo.id), failed),
    });
  };
  return (
    <div className="ph-bar">
      <PhotoSheets />
      <IconButton variant="ghost" icon="close" label={t('common.close')} onClick={onClose} />
      <i />
      <IconButton
        variant="ghost"
        icon="star"
        label={t('photo.favorite')}
        aria-pressed={photo.favorite}
        className="ph-star"
        onClick={() => void setFavorite(store, [photo], !photo.favorite).catch(failed)}
      />
      <IconButton
        variant="ghost"
        icon="edit"
        label={t('photo.edit')}
        onClick={() => show((sheet) => <EditSheet {...sheet} photo={photo} />)}
      />
      <IconButton
        variant="ghost"
        icon="plus"
        label={t('photo.album')}
        onClick={() =>
          show((sheet) => <AlbumSheet {...sheet} photos={[photo]} onDone={() => {}} />)
        }
      />
      {canShare() && (
        <IconButton
          variant="ghost"
          icon="share"
          label={t('choose.share')}
          disabled={files.isBusy}
          onClick={() => void files.share([photo])}
        />
      )}
      <IconButton
        variant="ghost"
        icon="download"
        label={t('photo.save')}
        disabled={files.isBusy}
        onClick={() => void files.save([photo], '')}
      />
      <IconButton
        variant="ghost"
        icon="trash"
        label={t('photo.delete')}
        onClick={() => void remove().catch(failed)}
      />
    </div>
  );
}

/** When, where and on which trip. All of it is there without a tap. */
function Facts({ photo }: { photo: Photo }) {
  const t = useTranslations('photo');
  const words = useWords();
  const { trips, placeOf } = useLibrary();
  const trip = useMemo(() => tripOf(photo, trips), [photo, trips]);
  const day = words.day(photo.day);
  const place = placeOf(photo);
  const facts = [
    photo.takenAt
      ? [day, photo.time && words.time(photo.time)].filter(Boolean).join(', ')
      : t('added', { day: words.date(photo.day) }),
    // “Kyoto · Seven days in Kyoto” says it twice.
    place && trip?.title.includes(place) ? undefined : place,
  ].filter(Boolean);
  return (
    <div key={photo.id} className="ph-facts" aria-live="polite">
      <h1 key={photo.caption} className={photo.caption ? 't-heading' : 'a-unseen'}>
        {words.name(photo)}
      </h1>
      <p key={`${facts.join()}${trip?.title}`}>
        {facts.map((fact, at) => (
          <span key={at}>
            {fact}
            {(at < facts.length - 1 || trip) && <i> · </i>}
          </span>
        ))}
        {trip && <span>{trip.title}</span>}
      </p>
    </div>
  );
}
