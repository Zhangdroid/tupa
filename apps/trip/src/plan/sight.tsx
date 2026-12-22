import { useTranslations } from '@tupa/app-web/i18n';
import { useLandmark } from '@tupa/app-web/world';
import { useEffect, useRef, useState } from 'react';
import { KindIcon } from '../app/kinds';
import { kindOf, type Stop } from '../core/model';

/** Only things to see. A dinner is not the temple beside it, even when it has its name. */
function useSight(stop: Stop, look = true) {
  const { title, itineraryV1 } = stop.record.payload;
  const { kind, latitude, longitude } = itineraryV1;
  return useLandmark(
    look && kindOf(kind) === 'activity' ? { name: title, latitude, longitude } : undefined,
  );
}

/** The sign of a plan: a photo of the sight when there is one, or the icon of its kind. */
export function StopMark({ stop }: { stop: Stop }) {
  const mark = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const [shown, setShown] = useState(false);
  // A long trip looks up only the days someone reads.
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry!.isIntersecting) return;
        setNear(true);
        watch.disconnect();
      },
      { rootMargin: '400px' },
    );
    watch.observe(mark.current!);
    return () => watch.disconnect();
  }, []);
  const photo = useSight(stop, near)?.photo;
  return (
    <span ref={mark} className="stop-mark" data-pictured={(photo && shown) || undefined}>
      <KindIcon kind={kindOf(stop.record.payload.itineraryV1.kind)} />
      {photo && (
        <img
          src={photo.smallUrl}
          alt=""
          referrerPolicy="no-referrer"
          onLoad={() => setShown(true)}
        />
      )}
    </span>
  );
}

/** A wide picture of the sight. Nothing without one. */
export function SightPhoto({ stop }: { stop: Stop }) {
  const photo = useSight(stop)?.photo;
  const [shown, setShown] = useState(false);
  return (
    photo && (
      <img
        className="focus-photo"
        src={photo.url}
        alt=""
        referrerPolicy="no-referrer"
        data-shown={shown || undefined}
        onLoad={() => setShown(true)}
      />
    )
  );
}

/** The sight a plan goes to: its photo, a few lines about it, and whom to thank for both. */
export function Sight({ stop }: { stop: Stop }) {
  const t = useTranslations('stop');
  const sight = useSight(stop);
  const [broken, setBroken] = useState(false);
  if (!sight) return null;
  const { summary } = sight;
  const photo = broken ? undefined : sight.photo;
  if (!photo && !summary) return null;
  const link = (href: string) =>
    function Source(chunks: React.ReactNode) {
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {chunks}
        </a>
      );
    };
  return (
    <section className="sight">
      {photo && (
        <img
          src={photo.url}
          alt={stop.record.payload.title}
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      )}
      {summary && <p>{summary.text}</p>}
      <small>
        {photo &&
          t.rich('photoCredit', {
            author: photo.author,
            license: photo.license,
            person: link(photo.sourceUrl),
            terms: link(photo.licenseUrl),
          })}
        {photo && summary && ' · '}
        {summary && link(summary.url)(t('wikipedia'))}
      </small>
    </section>
  );
}
