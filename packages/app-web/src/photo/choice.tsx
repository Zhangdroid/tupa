import type { WorldPhoto } from '@tupa/schemas/world';
import { Icon } from '@tupa/controls';
import { useTranslations } from '../i18n';
import { photoAddress, PhotoCredit } from './credit';

/** Photos to choose from in one row, and the drawing for no photo. Put it in a form. */
export function PhotoChoice({
  label,
  photos,
  value,
  onValueChange,
}: {
  label: string;
  photos: readonly WorldPhoto[];
  value: WorldPhoto | null;
  onValueChange: (photo: WorldPhoto | null) => void;
}) {
  const t = useTranslations('photo');
  return (
    <fieldset className="a-choices a-photos">
      <legend>{label}</legend>
      <div>
        {photos.map((photo, index) => (
          <button
            key={photo.id}
            type="button"
            aria-pressed={photo.id === value?.id}
            aria-label={photo.alt || t('number', { number: index + 1 })}
            style={{ background: photo.color }}
            onClick={() => onValueChange(photo)}
          >
            <img src={photoAddress(photo, 300)} alt="" loading="lazy" />
            <Icon name="check" />
          </button>
        ))}
        <button type="button" aria-pressed={!value} onClick={() => onValueChange(null)}>
          {t('drawing')}
          <Icon name="check" />
        </button>
      </div>
      {value && <PhotoCredit photo={value} />}
    </fieldset>
  );
}
