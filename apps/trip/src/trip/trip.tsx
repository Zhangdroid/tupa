import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useOpenRecord } from '@tupa/assistant';
import { Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty, Faces, SyncNote } from '@tupa/app-web/parts';
import { usePhotoPage } from '@tupa/app-web/photo';
import { useSnapshot } from '@tupa/app-web/records';
import { sceneOf, SceneSlot } from '@tupa/app-web/scene';
import { Avatar } from '@tupa/app-web/settings';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useFormats } from '../app/format';
import { openingDay, readTrip } from '../core/model';
import { useForms } from '../forms/sheets';
import { Ideas } from '../ideas/ideas';
import { List } from '../list/list';
import { Money } from '../money/money';
import { Stream } from '../plan/stream';
import { Greeting } from './greeting';
import { Head } from './head';
import { Tiles } from './tiles';

const route = getRouteApi('/$tripId');

/** The layout with two columns, as in styles.css. */
const columns = typeof matchMedia === 'undefined' ? undefined : matchMedia('(min-width: 960px)');
const useColumns = () =>
  useSyncExternalStore(
    (changed) => {
      columns?.addEventListener('change', changed);
      return () => columns?.removeEventListener('change', changed);
    },
    () => columns?.matches ?? false,
    () => false,
  );

export function Trip() {
  const t = useTranslations();
  const formats = useFormats();
  const open = useForms();
  const { records } = useSnapshot();
  const { tripId } = route.useParams();
  const { view, day, add } = route.useSearch();
  const navigate = useNavigate();
  const trip = useMemo(() => readTrip(records, tripId), [records, tripId]);

  useOpenRecord(trip && { type: 'tupa.trip', id: trip.record.id, title: trip.title });

  const photo = trip?.record.payload.photo;
  const onPhoto = usePhotoPage(photo);

  // In two columns only the right one changes. The trip itself stays on the left.
  const beside = useColumns();
  // The words glide between the pages of a trip. When it opens from its card, only the photo moves.
  const [entered] = useState(view);
  const [turned, setTurned] = useState(false);
  if (view !== entered && !turned) setTurned(true);
  const glides = !onPhoto || turned || undefined;

  useEffect(() => {
    if (trip) document.title = trip.title;
    return () => {
      document.title = 'Trip';
    };
  }, [trip]);

  if (!trip)
    return (
      <div className="page">
        <Empty
          title={t('trip.notFound')}
          body={t('trip.notFoundBody')}
          action={t('trip.back')}
          onAction={() => void navigate({ to: '/' })}
        />
      </div>
    );

  const plan = view === 'plan';
  const back = () =>
    void navigate(
      plan ? { to: '/' } : { to: '/$tripId', params: { tripId }, search: { view: 'plan' } },
    );
  const names = trip.people.map((person) => person.payload.name);
  const main = plan || beside;
  const title = main ? trip.title : t(`trip.${view}`);
  return (
    <div className="trip" data-photo={onPhoto || undefined} data-inner={!plan || undefined}>
      <Bar title={title} back={t(plan ? 'trip.back' : 'trip.backToPlan')} onBack={back}>
        <button
          type="button"
          className="round"
          aria-label={t('trip.edit')}
          onClick={() => open({ kind: 'trip', trip })}
        >
          <Icon name="edit" />
        </button>
        <Avatar onClick={() => open({ kind: 'settings' })} />
      </Bar>
      <header className="trip-head" data-still>
        {main && !onPhoto && (
          <SceneSlot scene={sceneOf(trip.record.payload.scene)} className="trip-scene" />
        )}
        <div
          className="trip-title"
          key={beside ? 'trip' : view}
          data-quiet
          data-page={(beside ? !onPhoto && !turned : glides) || undefined}
        >
          <Head
            photo={onPhoto ? photo : undefined}
            credit={main}
            title={
              <>
                <p className="trip-facts">
                  {main
                    ? [formats.phase(trip.phase), ...formats.facts(trip)].join(' · ')
                    : trip.title}
                </p>
                <h1 className="t-title">{title}</h1>
              </>
            }
          >
            {main && (
              <>
                <Greeting trip={trip} onOpen={(view) => open({ kind: 'view', trip, view })} />
                {names.length > 1 && (
                  <Faces names={names} label={t('trip.people', { count: names.length })} />
                )}
              </>
            )}
          </Head>
        </div>
        {main && <Tiles trip={trip} view={view} />}
      </header>
      <div className="trip-body" key={view} data-page={glides}>
        {plan && <Stream trip={trip} asked={day} />}
        {!plan && (
          <Card data-quiet>
            {beside && <h2 className="trip-page">{t(`trip.${view}`)}</h2>}
            {view === 'ideas' && (
              <Ideas
                trip={trip}
                onOpen={(idea) => open({ kind: 'stop', trip, idea })}
                onSchedule={(idea) => open({ kind: 'stop', trip, idea, day: openingDay(trip) })}
                onAdd={() => open({ kind: 'stop', trip })}
              />
            )}
            {view === 'money' && (
              <Money
                trip={trip}
                onOpen={(purchase) => open({ kind: 'expense', trip, purchase })}
                onAdd={() => open({ kind: 'expense', trip })}
              />
            )}
            {view === 'list' && <List trip={trip} focus={add ?? false} />}
          </Card>
        )}
        <SyncNote />
      </div>
    </div>
  );
}

/** Stays at the top. The title moves into it once the large one has scrolled away. */
function Bar({
  title,
  back,
  onBack,
  children,
}: {
  title: string;
  back: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => {
      const heading = document.querySelector('.trip-title h1')?.getBoundingClientRect();
      setScrolled(Boolean(heading && heading.bottom < bar.current!.offsetHeight));
    };
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [title]);
  return (
    <div className="trip-bar" ref={bar} data-scrolled={scrolled || undefined}>
      <button type="button" className="round" aria-label={back} onClick={onBack}>
        <Icon name="left" />
      </button>
      <b aria-hidden="true">
        <span>{title}</span>
      </b>
      {children}
    </div>
  );
}
