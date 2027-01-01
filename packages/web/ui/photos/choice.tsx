import { Button, Icon, toast } from '@tupa/controls';
import { useTranslations } from '../../core/i18n';
import { photoAddress, PhotoCredit } from './credit';
import { draftPhoto, isOwn, preparePicture, type AnyPhoto, type Cover, type OwnPhoto } from './own';
import { MiddleSheet } from './middle-sheet';
import { useRef, useState } from 'react';

/** Photos to choose from in one row, and the drawing for no photo. Put it in a form. */
export function PhotoChoice({
  label,
  photos,
  value,
  onValueChange,
  drawing = true,
  onOwn,
}: {
  label: string;
  photos: readonly AnyPhoto[];
  value: AnyPhoto | null;
  onValueChange: (photo: AnyPhoto | null) => void;
  /** Offers the drawing in the same row. Leave it out when the app has a row of drawings. */
  drawing?: boolean;
  /**
   * Offers a picture of the person's own. It is ready to keep. `before` is the picture that it is
   * another part of.
   */
  onOwn?: (photo: AnyPhoto, picture: { file: Blob; cover: Cover }, before?: string) => void;
}) {
  const t = useTranslations('photo');
  const files = useRef<HTMLInputElement>(null);
  /** A picture that was just chosen makes room for itself. The others make way. */
  const atFirst = useRef(new Set(photos.map(({ id }) => id)));
  const take = async (file: File | undefined) => {
    if (!file) return;
    try {
      const picture = await preparePicture(file);
      onOwn?.(draftPhoto(picture), picture);
    } catch {
      toast(t('unreadable'));
    }
  };
  /** A picture that was moved, and the whole one that it comes from, so it can move back. */
  const wholes = useRef(new Map<string, { file: Blob; width: number; height: number }>());
  const [moving, setMoving] = useState<{
    id: string;
    open: boolean;
    url: string;
    file: Blob;
    width: number;
    height: number;
  }>();
  const adjust = async (photo: OwnPhoto) => {
    try {
      const known = wholes.current.get(photo.id);
      const { width, height } = known ?? photo;
      const file = known?.file ?? (await (await fetch(await photo.read())).blob());
      setMoving({ id: photo.id, open: true, url: URL.createObjectURL(file), file, width, height });
    } catch {
      toast(t('unreadable'));
    }
  };
  return (
    <>
      <fieldset className="a-choices a-photos">
        <legend>{label}</legend>
        <div>
          {onOwn && (
            <button type="button" className="a-photo-own" onClick={() => files.current?.click()}>
              <Icon name="photo" />
              {t('own')}
              <input
                ref={files}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  void take(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </button>
          )}
          {photos.map((photo, index) => (
            <button
              key={photo.id}
              type="button"
              data-new={(isOwn(photo) && !atFirst.current.has(photo.id)) || undefined}
              aria-pressed={photo.id === value?.id}
              aria-label={('alt' in photo && photo.alt) || t('number', { number: index + 1 })}
              style={{ background: photo.color }}
              onClick={() => onValueChange(photo)}
            >
              {/* Without a connection its color stands in, not the browser's mark for a missing picture. */}
              <img
                src={photoAddress(photo, 300)}
                alt=""
                loading="lazy"
                onError={(event) => (event.currentTarget.hidden = true)}
              />
              <Icon name="check" />
            </button>
          ))}
          {drawing && (
            <button type="button" aria-pressed={!value} onClick={() => onValueChange(null)}>
              {t('drawing')}
              <Icon name="check" />
            </button>
          )}
        </div>
        {value && <PhotoCredit photo={value} />}
        {onOwn && value && isOwn(value) && (
          <Button variant="ghost" className="a-photo-adjust" onClick={() => void adjust(value)}>
            {t('adjust')}
          </Button>
        )}
      </fieldset>
      {/* Not among the photos, whose size its button would take. */}
      {moving && (
        <MiddleSheet
          key={moving.url}
          open={moving.open}
          picture={moving}
          onSave={async (part) => {
            const { file, width, height } = moving;
            const picture = await preparePicture(file, undefined, part);
            const draft = draftPhoto(picture);
            wholes.current.set(draft.id, { file, width, height });
            onOwn?.(draft, picture, moving.id);
          }}
          onClose={() => {
            setMoving({ ...moving, open: false });
            setTimeout(() => URL.revokeObjectURL(moving.url), 1000);
          }}
        />
      )}
    </>
  );
}
