import { useOriginal, useSmall } from '@tupa/app-web/photo/small';
import { useEffect, useRef, useState } from 'react';
import type { Page, Picture as Kept } from '../core/model';

/** The same name on two pages lets the picture travel from one to the other. */
export const travel = ({ id }: Pick<Page, 'id'>) => ({ viewTransitionName: `page-${id}` });

const shot = (picture: Kept | undefined) =>
  picture && { zoneId: picture.zoneId, assetId: picture.assetId };

/** The picture that stands for a page. One without a picture leaves its room to the words. */
export function Thumb({ page }: { page: Page }) {
  const small = useSmall(shot(page.cover));
  if (!page.cover) return null;
  return (
    <span className="cl-thumb" style={travel(page)}>
      {small && <img src={small.url} alt="" draggable={false} />}
    </span>
  );
}

/** Whether someone is about to see it. A long page would fill the memory otherwise. */
function useNear() {
  const ref = useRef<HTMLSpanElement>(null);
  const [isNear, setNear] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), {
      rootMargin: '1200px',
    });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, []);
  return { ref, isNear };
}

/** A picture in its full size. Its place is there before it is. */
export function Shot({
  picture,
  alt = '',
  className = '',
}: {
  picture: Kept;
  alt?: string;
  className?: string;
}) {
  const { ref, isNear } = useNear();
  const small = useSmall(isNear ? shot(picture) : undefined);
  const large = useOriginal(isNear ? shot(picture) : undefined);
  const url = large ?? small?.url;
  return (
    <span
      ref={ref}
      className={`cl-shot ${className}`.trim()}
      style={{ aspectRatio: `${picture.width} / ${picture.height}` }}
    >
      {url && <img src={url} alt={alt} draggable={false} />}
    </span>
  );
}
