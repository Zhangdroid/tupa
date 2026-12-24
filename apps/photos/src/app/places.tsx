import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { stepBack } from '@tupa/app-web/app/back';
import { useTranslations } from '@tupa/app-web/i18n';
import { TupaMap, type MapPlace } from '@tupa/app-web/map';
import { Empty } from '@tupa/app-web/parts';
import { useSmall } from '@tupa/app-web/photo/small';
import { Icon } from '@tupa/controls';
import { useMemo } from 'react';
import type { Photo } from '../core/model';
import { useLibrary } from './library';
import { useWords } from './words';

/** Where the photos were taken. A sign is the photo itself. */
export function Places() {
  const t = useTranslations();
  const words = useWords();
  const { photos, known } = useLibrary();
  const navigate = useNavigate();
  const router = useRouter();
  const places = useMemo(
    () =>
      photos.flatMap((photo): MapPlace[] =>
        photo.place
          ? [
              {
                ...photo.place,
                id: photo.id,
                label: words.name(photo),
                sign: <Sign photo={photo} />,
              },
            ]
          : [],
      ),
    [photos, words],
  );
  const without = photos.length - places.length;
  const close = () => {
    const isHome = (href: string) => /\/photos\/?$/.test(new URL(href, location.origin).pathname);
    if (!stepBack(router, isHome)) void navigate({ to: '/' });
  };
  return (
    <div className="ph-map">
      {places.length > 0 ? (
        <TupaMap
          whole
          pictures={50}
          places={places}
          several={(count) => t('wall.photos', { count })}
          room={{ top: 176, right: 48, bottom: 60, left: 48 }}
          onChoose={(id) =>
            id &&
            void navigate({
              to: '/$photoId',
              params: { photoId: id },
              resetScroll: false,
              viewTransition: false,
            })
          }
        />
      ) : !known ? (
        <div aria-busy="true" />
      ) : (
        <div className="ph-gone">
          <Empty title={t('map.empty')} body={t('map.emptyBody')} />
        </div>
      )}
      <header data-page>
        <button type="button" onClick={close} aria-label={t('common.back')}>
          <Icon name="left" />
        </button>
        <div>
          <h1 className="t-heading">{t('map.title')}</h1>
          {places.length > 0 && without > 0 && (
            <Link to="/" search={{ show: 'unplaced' }}>
              {t('map.without', { count: without })}
              <Icon name="right" />
            </Link>
          )}
        </div>
      </header>
    </div>
  );
}

function Sign({ photo }: { photo: Photo }) {
  const small = useSmall(photo);
  return small ? <img src={small.url} alt="" draggable={false} /> : <Icon name="photo" />;
}
