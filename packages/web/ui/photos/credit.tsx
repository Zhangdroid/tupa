import { useTranslations } from '../../core/i18n';
import { isOwn, type AnyPhoto } from './own';

/** An address for a picture of this width, cut to `ratio` when it is given. The source keeps its own parameters, which count views. */
export function photoAddress(photo: AnyPhoto, width: number, ratio?: number) {
  if (isOwn(photo)) return photo.url;
  const url = new URL(photo.url);
  if (url.hostname === 'images.unsplash.com')
    for (const [key, value] of Object.entries({ w: width, q: 75, fm: 'jpg', fit: 'max' }))
      url.searchParams.set(key, String(value));
  // A tall screen shows a third of a wide photo. The source finds the third with the most in it.
  if (url.hostname === 'images.unsplash.com' && ratio)
    for (const [key, value] of Object.entries({
      h: Math.round(width / ratio),
      fit: 'crop',
      crop: 'entropy',
    }))
      url.searchParams.set(key, String(value));
  return url.href;
}

/** Thanks the photographer. Show it on every page with a photo. The person's own needs no thanks. */
export function PhotoCredit({ photo }: { photo: AnyPhoto }) {
  const t = useTranslations('photo');
  if (isOwn(photo)) return null;
  return (
    <p className="a-credit">
      {t.rich('credit', {
        author: photo.author,
        source: photo.source,
        person: (chunks) => (
          <a href={photo.authorUrl} target="_blank" rel="noreferrer">
            {chunks}
          </a>
        ),
        site: (chunks) => (
          <a href={photo.sourceUrl} target="_blank" rel="noreferrer">
            {chunks}
          </a>
        ),
      })}
    </p>
  );
}
