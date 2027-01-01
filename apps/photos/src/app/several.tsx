import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { Icon, IconButton, toast, type IconName } from '@tupa/controls';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { removePhotos, setFavorite } from '../core/actions';
import { addToAlbum, takeFromAlbum, type Album } from '../core/albums';
import type { Photo } from '../core/model';
import { useChoosing } from './choosing';
import { canShare, saveFiles, shareFiles } from './files';
import { useLibrary } from './library';
import { AlbumSheet, PlaceSheet, ReadySheet } from './several-sheets';

/** Saves and shares originals. `isBusy` while they are fetched, which can take a moment. */
export function useFiles() {
  const t = useTranslations();
  const store = useRecords();
  const show = useSheets();
  const [isBusy, setBusy] = useState(false);
  // Returns whether all of them went.
  const run = useCallback(
    async (work: () => Promise<number>) => {
      setBusy(true);
      try {
        const missing = await work();
        if (missing) toast(t('choose.away', { count: missing }));
        return !missing;
      } catch {
        toast(t('choose.failed'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t],
  );
  return {
    isBusy,
    save: (photos: readonly Photo[], name: string) => run(() => saveFiles(store, photos, name)),
    share: (photos: readonly Photo[]) =>
      run(() =>
        shareFiles(store, photos, (files) =>
          show((sheet) => <ReadySheet {...sheet} files={files} />),
        ),
      ),
  };
}

/**
 * What can be done with the chosen photos. It lies over the wall, so it is a solid strip: the glass
 * of a page is drawn below its photos.
 */
export function SeveralBar({
  album,
  shown,
  onFilled,
}: {
  album: Album | undefined;
  /** What hangs on the wall now. */
  shown: readonly Photo[];
  onFilled: (album: string) => void;
}) {
  const t = useTranslations();
  const store = useRecords();
  const show = useSheets();
  const files = useFiles();
  const { photos, albums } = useLibrary();
  const { chosen, target: targetId, set, stop } = useChoosing();
  const target = albums.find(({ id }) => id === targetId);
  const chosenPhotos = useMemo(
    () => photos.filter(({ id }) => chosen?.has(id) && !target?.links.has(id)),
    [photos, chosen, target],
  );
  const count = chosenPhotos.length;
  const isAll = shown.length > 0 && shown.every(({ id }) => chosen?.has(id));
  const failed = () => toast(t('common.saveFailed'));
  const withUndo = (message: string, undo: () => Promise<unknown>) => {
    stop();
    toast(message, { onUndo: () => void undo().catch(failed) });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      // The first one empties the search, as everywhere.
      if (document.activeElement?.matches('input:not(:placeholder-shown)')) return;
      stop();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [stop]);

  const areFavorites = count > 0 && chosenPhotos.every(({ favorite }) => favorite);
  const actions: {
    id: string;
    icon: IconName;
    label: string;
    run: () => Promise<unknown> | void;
  }[] = [
    {
      id: 'favorite',
      icon: 'star',
      label: t(areFavorites ? 'choose.unfavorite' : 'choose.favorite'),
      run: () => setFavorite(store, chosenPhotos, !areFavorites).then(stop),
    },
    album
      ? {
          id: 'take',
          icon: 'minus',
          label: t('choose.take'),
          run: async () =>
            withUndo(t('choose.taken'), await takeFromAlbum(store, album, chosenPhotos)),
        }
      : {
          id: 'album',
          icon: 'plus',
          label: t('choose.album'),
          run: () => show((sheet) => <AlbumSheet {...sheet} photos={chosenPhotos} onDone={stop} />),
        },
    {
      id: 'place',
      icon: 'pin',
      label: t('choose.place'),
      run: () => show((sheet) => <PlaceSheet {...sheet} photos={chosenPhotos} onDone={stop} />),
    },
    ...(canShare()
      ? [
          {
            id: 'share',
            icon: 'share' as const,
            label: t('choose.share'),
            run: async () => (await files.share(chosenPhotos)) && stop(),
          },
        ]
      : []),
    {
      id: 'save',
      icon: 'download',
      label: t('choose.save'),
      run: async () =>
        (await files.save(chosenPhotos, album?.title ?? `Tupa ${today()}`)) && stop(),
    },
    {
      id: 'delete',
      icon: 'trash',
      label: t('choose.delete'),
      run: async () =>
        withUndo(t('choose.deleted', { count }), await removePhotos(store, chosenPhotos)),
    },
  ];

  // Outside of the page, which lies below the band that fades it out at the bottom.
  return createPortal(
    <div className="ph-several" role="toolbar" aria-label={t('choose.title')}>
      <div>
        <IconButton variant="ghost" icon="close" label={t('choose.stop')} onClick={stop} />
        <b aria-live="polite">{count ? t('choose.count', { count }) : t('choose.title')}</b>
        <button
          type="button"
          className="ph-all"
          disabled={!shown.length}
          onClick={() => {
            set(
              shown.map(({ id }) => id),
              !isAll,
            );
          }}
        >
          {t(isAll ? 'choose.none' : 'choose.all')}
        </button>
      </div>
      {target ? (
        <button
          type="button"
          className="ph-fill"
          disabled={!count}
          onClick={() =>
            void addToAlbum(store, target, chosenPhotos).then((undo) => {
              withUndo(t('album.added', { count, album: target.title }), undo);
              onFilled(target.id);
            }, failed)
          }
        >
          {t('album.addTo', { album: target.title })}
        </button>
      ) : (
        <ul>
          {actions.map(({ id, icon, label, run }) => (
            <li key={id}>
              <button
                type="button"
                disabled={!count || files.isBusy}
                aria-busy={(files.isBusy && (id === 'save' || id === 'share')) || undefined}
                onClick={() => void Promise.resolve(run()).catch(failed)}
              >
                <Icon name={icon} />
                <span>{label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>,
    document.body,
  );
}
