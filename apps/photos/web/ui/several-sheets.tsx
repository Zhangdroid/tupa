import { FormActions, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSmall } from '@tupa/app-web/photo/small';
import { useRecords } from '@tupa/app-web/records';
import { deviceZone } from '@tupa/app-web/time';
import { Button, Icon, Sheet, TextField, toast } from '@tupa/controls';
import { useState } from 'react';
import { placePhotos } from '../core/actions';
import { addToAlbum, createAlbum, removeAlbum, renameAlbum, type Album } from '../core/albums';
import { counted } from '../core/chapters';
import type { Photo } from '../core/model';
import { handOver } from './files';
import { useLibrary } from './library';
import { useWords } from './words';
import { PlaceField, usePlace } from './place-field';

/** Where several photos were taken. */
export function PlaceSheet({
  photos,
  onDone,
  ...sheet
}: OpenSheet & { photos: readonly Photo[]; onDone: () => void }) {
  const t = useTranslations();
  const store = useRecords();
  const { read, ...place } = usePlace('');
  const [isMissing, setMissing] = useState(false);
  return (
    <FormSheet
      {...sheet}
      title={t('choose.placeOf', { count: photos.length })}
      onSave={async () => {
        const chosen = read();
        setMissing(!chosen);
        if (!chosen) return false;
        const undo = await placePhotos(store, photos, chosen, deviceZone());
        onDone();
        toast(t('choose.placed', { count: photos.length, place: place.text }), {
          onUndo: () => void undo().catch(() => toast(t('common.saveFailed'))),
        });
        return undefined;
      }}
    >
      <PlaceField {...place} error={isMissing ? t('choose.noPlace') : null} />
    </FormSheet>
  );
}

/** Puts photos into an album that is there, with one tap, or into a new one. */
export function AlbumSheet({
  photos,
  onDone,
  open,
  onClose,
}: OpenSheet & { photos: readonly Photo[]; onDone: () => void }) {
  const t = useTranslations();
  const store = useRecords();
  const { albums } = useLibrary();
  const [title, setTitle] = useState('');
  const [isMissing, setMissing] = useState(false);
  // The field comes when someone asks for it, or when there is nothing else to do.
  const [isNew, setNew] = useState(!albums.length);
  const failed = () => toast(t('common.saveFailed'));
  const done = (album: string, undo: () => Promise<unknown>) => {
    onDone();
    toast(t('album.added', { count: photos.length, album }), {
      onUndo: () => void undo().catch(failed),
    });
  };
  const add = async (album: Album) => {
    onClose();
    done(album.title, await addToAlbum(store, album, photos));
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('album.add', { count: photos.length })}
    >
      <div className="ph-chapters ph-into">
        <ul>
          {albums.map((album) => (
            <li key={album.id}>
              <Line album={album} onPick={() => void add(album).catch(failed)} />
            </li>
          ))}
          {!isNew && (
            <li>
              <button type="button" onClick={() => setNew(true)}>
                <span className="ph-cover">
                  <Icon name="plus" />
                </span>
                <span>
                  <b>{t('album.new')}</b>
                </span>
              </button>
            </li>
          )}
        </ul>
        {isNew && (
          <div className="ph-new">
            <TextField
              label={t('album.new')}
              example={t('album.example')}
              maxLength={200}
              autoComplete="off"
              autoFocus
              value={title}
              error={isMissing ? t('album.noName') : null}
              onChange={(event) => setTitle(event.target.value)}
            />
            <FormActions
              saveLabel={t('album.create')}
              onSaved={onClose}
              onSave={async () => {
                setMissing(!title.trim());
                if (!title.trim()) return false;
                done(title.trim(), await createAlbum(store, title, photos));
                return undefined;
              }}
            />
          </div>
        )}
      </div>
    </Sheet>
  );
}

export const coverOf = ({ photos }: Album) =>
  photos.find(({ favorite, isFilm }) => favorite && !isFilm) ??
  photos.find(({ isFilm }) => !isFilm) ??
  photos[0]!;

function Line({ album, onPick }: { album: Album; onPick: () => void }) {
  const words = useWords();
  const small = useSmall(coverOf(album));
  return (
    <button type="button" onClick={onPick}>
      <span className="ph-cover">{small && <img src={small.url} alt="" />}</span>
      <span>
        <b>{album.title}</b>
        <small>{words.count(counted(album.photos))}</small>
      </span>
    </button>
  );
}

/** Its name, and the way to be rid of it. */
export function EditAlbumSheet({
  album,
  onRemoved,
  ...sheet
}: OpenSheet & { album: Album; onRemoved: () => void }) {
  const t = useTranslations();
  const store = useRecords();
  const [title, setTitle] = useState(album.title);
  const failed = () => toast(t('common.saveFailed'));
  const remove = async () => {
    sheet.onClose();
    onRemoved();
    const undo = await removeAlbum(store, album);
    toast(t('album.removed'), { onUndo: () => void undo().catch(failed) });
  };
  return (
    <FormSheet
      {...sheet}
      title={t('album.edit')}
      onDelete={() => void remove().catch(failed)}
      onSave={async () => {
        if (!title.trim()) return false;
        await renameAlbum(store, album, title);
        return undefined;
      }}
    >
      <TextField
        label={t('album.name')}
        maxLength={200}
        autoComplete="off"
        value={title}
        error={title.trim() ? null : t('album.noName')}
        onChange={(event) => setTitle(event.target.value)}
      />
    </FormSheet>
  );
}

/** The files took a while to arrive, and the browser wants another tap before it opens its menu. */
export function ReadySheet({ open, onClose, files }: OpenSheet & { files: File[] }) {
  const t = useTranslations('choose');
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('ready', { count: files.length })}
      footer={
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            void handOver(files);
          }}
        >
          {t('share')}
        </Button>
      }
    >
      {null}
    </Sheet>
  );
}
