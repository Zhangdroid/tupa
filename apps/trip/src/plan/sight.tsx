import { preferences } from '@tupa/account/preferences';
import { usePreferences } from '@tupa/account/react';
import { SettingsSection } from '@tupa/app-web/settings';
import { SwitchRow } from '@tupa/controls';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { useSession } from '@tupa/app-web/session';
import { useLandmark, useSpots } from '@tupa/app-web/world';
import type { TripDestination } from '@tupa/schemas/trip';
import type { WorldLandmark } from '@tupa/schemas/world';
import { createContext, use, useEffect, useRef, useState } from 'react';
import { KindIcon } from '../app/kinds';
import { kindOf, type IdeaRecord, type Stop } from '../core/model';

/** A lookup tells the source where someone goes, so they can turn it off. */
const useShowsSights = () => usePreferences().sights !== 'hidden';

/** Turns the photos of sights on and off, for all devices of the person. */
export function SightsSetting() {
  const t = useTranslations('sights');
  return (
    <SettingsSection>
      <SwitchRow
        checked={useShowsSights()}
        onCheckedChange={(shown) => preferences.set('sights', shown ? undefined : 'hidden')}
      >
        {t('label')}
        <small>{t('detail')}</small>
      </SwitchRow>
    </SettingsSection>
  );
}

/** Samples look nothing up. What is known of their sights comes along with the app. */
function useSampleSight(title: string | undefined) {
  const locale = useLocale();
  const { demo } = useSession();
  const [sights, setSights] = useState<Record<string, WorldLandmark>>();
  const wanted = demo && title !== undefined;
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    const file =
      locale === 'zh-Hans'
        ? import('../../shared/sights.zh-Hans.json')
        : import('../../shared/sights.en.json');
    void file.then((found) => current && setSights(found.default));
    return () => {
      current = false;
    };
  }, [wanted, locale]);
  return wanted ? sights?.[title] : undefined;
}

/** Where the trip goes, to find the sights that have only a name. */
export const Destinations = createContext<readonly TripDestination[]>([]);

/** Only things to see. A dinner is not the temple beside it, even when it has its name. */
function useSight(stop: Stop, look = true) {
  const { title, itineraryV1 } = stop.record.payload;
  const { kind, place, address, latitude, longitude } = itineraryV1;
  const wanted = useShowsSights() && look && kindOf(kind) === 'activity';
  const sample = useSampleSight(wanted ? title : undefined);
  const { id } = stop.record;
  const spot = useSpots(
    wanted && latitude === undefined ? [{ id, name: place ?? title, address, loose: !place }] : [],
    use(Destinations),
  ).get(id);
  const found = useLandmark(
    wanted ? { name: title, ...(spot ?? { latitude, longitude }) } : undefined,
  );
  return sample ?? found;
}

/** An idea often has no position, so the map service looks for it first. */
export function useIdeaSight(idea: IdeaRecord, near: TripDestination | undefined, look: boolean) {
  const { name, kind, location } = idea.payload;
  const wanted = useShowsSights() && look && kindOf(kind) === 'activity';
  const sample = useSampleSight(wanted ? name : undefined);
  const looked = useSpots(
    wanted && !location ? [{ id: idea.id, name, loose: true }] : [],
    near ? [near] : [],
  ).get(idea.id);
  const spot = wanted && location ? { latitude: location.lat, longitude: location.lng } : looked;
  const found = useLandmark(spot ? { name, ...spot } : undefined);
  return sample ?? found;
}

/** True from the moment that it comes near the screen. A long trip looks up only what someone reads. */
export function useNear<T extends HTMLElement>() {
  const element = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry!.isIntersecting) return;
        setNear(true);
        watch.disconnect();
      },
      { rootMargin: '400px' },
    );
    watch.observe(element.current!);
    return () => watch.disconnect();
  }, []);
  return [element, near] as const;
}

/** The sign of a plan: a photo of the sight when there is one, or the icon of its kind. */
export function StopMark({ stop }: { stop: Stop }) {
  const [mark, near] = useNear<HTMLSpanElement>();
  const [shown, setShown] = useState(false);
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
  const sight = useSight(stop);
  const [broken, setBroken] = useState(false);
  if (!sight?.photo && !sight?.summary) return null;
  const photo = broken ? undefined : sight.photo;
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
      <SightText sight={sight} />
    </section>
  );
}

/** A few lines about a sight, and whom to thank for them and for the photo. */
export function SightText({ sight }: { sight: WorldLandmark }) {
  const t = useTranslations('stop');
  const { photo, summary } = sight;
  const link = (href: string) =>
    function Source(chunks: React.ReactNode) {
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {chunks}
        </a>
      );
    };
  return (
    <>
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
    </>
  );
}
