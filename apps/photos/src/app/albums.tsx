import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSmall } from '@tupa/app-web/photo/small';
import { Button, Icon, IconButton } from '@tupa/controls';
import type { ReactNode } from 'react';
import type { Album } from '../core/albums';
import type { Photo } from '../core/model';
import { useChoosing } from './choosing';
import { coverOf, EditAlbumSheet } from './several-sheets';
import { useWords } from './words';

/** Every album with a photo of it. */
export function Albums({ albums }: { albums: readonly Album[] }) {
  return (
    <ul className="ph-albums">
      {albums.map((album) => (
        <li key={album.id}>
          <Cover album={album} />
        </li>
      ))}
    </ul>
  );
}

function Cover({ album }: { album: Album }) {
  const t = useTranslations('wall');
  const words = useWords();
  const first = coverOf(album);
  const more = album.photos.filter((photo) => photo !== first).slice(0, 2);
  const [last, oldest] = [album.photos[0]!, album.photos.at(-1)!];
  return (
    <Link to="/" search={{ show: 'albums', album: album.id }} viewTransition={false}>
      <span className="ph-covers" data-count={1 + more.length}>
        {[first, ...more].map((photo) => (
          <Picture key={photo.id} photo={photo} />
        ))}
      </span>
      <b>{album.title}</b>
      <small>
        <span>{t('photos', { count: album.photos.length })}</span>
        <span aria-hidden> · </span>
        <span>{words.range(oldest.day, last.day)}</span>
      </small>
    </Link>
  );
}

function Picture({ photo }: { photo: Photo }) {
  const small = useSmall(photo);
  return (
    <span className="ph-tile">
      {small && <img src={small.url} alt="" draggable={false} />}
      {small === null && <Icon name={photo.isFilm ? 'film' : 'photo'} />}
    </span>
  );
}

/** A name over the wall, and the way back from it. */
export function Head({
  title,
  facts,
  back,
  onBack,
  children,
}: {
  title: string;
  facts: readonly string[];
  back: string;
  onBack: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="ph-album">
      <IconButton variant="ghost" icon="left" label={back} onClick={onBack} />
      <div>
        <h2 className="t-heading">{title}</h2>
        <p>
          {facts.map((fact, at) => (
            <span key={fact}>{at < facts.length - 1 ? `${fact} · ` : fact}</span>
          ))}
        </p>
      </div>
      {children && <span>{children}</span>}
    </header>
  );
}

/** The name over the photos of one album, and what can be done with it. */
export function AlbumHead({ album }: { album: Album }) {
  const t = useTranslations();
  const words = useWords();
  const show = useSheets();
  const { start } = useChoosing();
  const router = useRouter();
  const navigate = useNavigate();
  const goBack = () => {
    const isList = (href: string) => {
      const { pathname, searchParams } = new URL(href, location.origin);
      return (
        /\/photos\/?$/.test(pathname) &&
        searchParams.get('show') === 'albums' &&
        !searchParams.has('album')
      );
    };
    if (!stepBack(router, isList))
      void navigate({ to: '/', search: { show: 'albums' }, replace: true, viewTransition: false });
  };
  const [last, first] = [album.photos[0]!, album.photos.at(-1)!];
  return (
    <Head
      title={album.title}
      facts={[t('wall.photos', { count: album.photos.length }), words.range(first.day, last.day)]}
      back={t('album.all')}
      onBack={goBack}
    >
      <Button
        onClick={() => {
          start([], album.id);
          void navigate({ to: '/', search: {}, viewTransition: false });
        }}
      >
        <Icon name="plus" />
        {t('album.fill')}
      </Button>
      <IconButton
        icon="edit"
        label={t('album.edit')}
        onClick={() =>
          show((sheet) => <EditAlbumSheet {...sheet} album={album} onRemoved={goBack} />)
        }
      />
    </Head>
  );
}
