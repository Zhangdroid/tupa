import type { WorldPhoto } from '@tupa/schemas/world';
import { PhotoCredit } from '@tupa/app-web/photo';
import type { ReactNode } from 'react';

/** The name of a trip and what there is to say about it. With a photo, it lies on the photo. */
export function Head({
  photo,
  title,
  className = '',
  children,
}: {
  photo: WorldPhoto | undefined;
  title: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`head ${className}`}
      {...(photo && { 'data-theme': 'dark', 'data-on-photo': '' })}
    >
      {title}
      {children}
      {photo && <PhotoCredit photo={photo} />}
    </div>
  );
}
