import { useMatch, useNavigate } from '@tanstack/react-router';
import { type AddItem, Dock } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSnapshot } from '@tupa/app-web/records';
import { useForms } from '../forms/sheets';
import { openingDay, readTrip, readTrips } from '../core/model';
import { dayInView, DayRail } from '../plan/day-rail';

export const tripViews = ['plan', 'ideas', 'money', 'list'] as const;
export type TripViewName = (typeof tripViews)[number];

/** One button to add things. It knows which trip it adds to. On a trip, its days float beside it. */
export function AppDock() {
  const t = useTranslations();
  const navigate = useNavigate();
  const open = useForms();
  const { records } = useSnapshot();
  const match = useMatch({ from: '/$tripId', shouldThrow: false });
  const inside = match && readTrip(records, match.params.tripId);
  const labels = {
    navigation: t('nav.label'),
    add: t('nav.add'),
    close: t('common.close'),
    undo: t('common.undo'),
  };

  // On the first screen, adding goes to the trip that is under way.
  const under = inside ? undefined : readTrips(records)[0];
  const trip =
    inside ?? (under?.phase.kind === 'now' ? readTrip(records, under.record.id) : undefined);
  const quick: AddItem[] = trip
    ? [
        { id: 'say', label: t('say.title'), icon: 'chat' },
        { id: 'stop', label: t('nav.stop'), icon: 'pin' },
        { id: 'expense', label: t('nav.expense'), icon: 'receipt' },
        { id: 'idea', label: t('nav.idea'), icon: 'idea' },
        { id: 'task', label: t('nav.task'), icon: 'list' },
      ]
    : [];
  const add = {
    title: trip ? t('nav.addTo', { title: trip.title }) : t('nav.add'),
    items: inside
      ? quick
      : [...quick.slice(0, 3), { id: 'trip', label: t('nav.trip'), icon: 'plane' as const }],
    onSelect(id: string) {
      if (id === 'trip') open({ kind: 'trip' });
      if (!trip) return;
      const params = { tripId: trip.record.id };
      const day = inside ? dayInView(inside) : openingDay(trip);
      if (id === 'say') open({ kind: 'say', trip, day });
      if (id === 'stop') open({ kind: 'stop', trip, day });
      if (id === 'idea') open({ kind: 'stop', trip });
      if (id === 'expense') open({ kind: 'expense', trip });
      if (id === 'task')
        void navigate({ to: '/$tripId', params, search: { view: 'list', add: true } });
    },
  };

  return (
    <>
      {inside && match.search.view === 'plan' && <DayRail key={inside.record.id} trip={inside} />}
      <Dock {...(!match || inside ? { add } : {})} labels={labels} />
    </>
  );
}
