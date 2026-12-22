import type { WorldPhoto } from '@tupa/schemas/world';
import { PhotoCredit } from '@tupa/app-web/photo';
import type { ReactNode } from 'react';

/** The name of a trip and what there is to say about it. With a photo, it lies on the photo. */
export function Head({
  photo,
  title,
  credit = true,
  children,
}: {
  photo: WorldPhoto | undefined;
  title: ReactNode;
  /** Whether the photographer is named here. */
  credit?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="head" {...(photo && { 'data-theme': 'dark', 'data-on-photo': '' })}>
      {title}
      {children}
      {credit && photo && <PhotoCredit photo={photo} />}
    </div>
  );
}
