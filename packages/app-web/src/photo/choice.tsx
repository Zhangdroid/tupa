import { Icon, toast } from '@tupa/controls';
import { useTranslations } from '../i18n';
import { photoAddress, PhotoCredit } from './credit';
import { draftPhoto, isOwn, preparePicture, type AnyPhoto, type Cover } from './own';
import { useRef } from 'react';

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
  /** Offers a picture of the person's own. It is ready to keep. */
  onOwn?: (photo: AnyPhoto, picture: { file: Blob; cover: Cover }) => void;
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
  return (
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
    </fieldset>
  );
}
