import type { WorldPhoto } from '@tupa/schemas/world';
import type { ReactNode } from 'react';

/** The name of a trip and what there is to say about it. With a photo, it lies on the photo. */
export function Head({
  photo,
  title,
  children,
}: {
  photo: WorldPhoto | undefined;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="head" {...(photo && { 'data-theme': 'dark', 'data-on-photo': '' })}>
      {title}
      {children}
    </div>
  );
}
