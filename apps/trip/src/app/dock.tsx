import { useMatch, useNavigate, useRouterState } from '@tanstack/react-router';
import { Dock, pageTransitionTo, type AddItem } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSnapshot } from '@tupa/app-web/records';
import { useForms } from '../forms/sheets';
import { openingDay, readTrip, readTrips } from '../core/model';

export const tripViews = ['plan', 'ideas', 'money', 'list'] as const;
export type TripViewName = (typeof tripViews)[number];

/** The toolbar follows the screen: the whole app at the top level, one trip inside a trip. */
export function AppDock() {
  const t = useTranslations();
  const navigate = useNavigate();
  const open = useForms();
  const { records } = useSnapshot();
  const path = useRouterState({ select: (state) => state.location.pathname });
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
        { id: 'stop', label: t('nav.stop'), icon: 'pin' },
        { id: 'expense', label: t('nav.expense'), icon: 'receipt' },
        { id: 'idea', label: t('nav.idea'), icon: 'star' },
        { id: 'task', label: t('nav.task'), icon: 'check' },
      ]
    : [];
  const add = {
    title: trip ? t('nav.addTo', { title: trip.title }) : t('nav.add'),
    items: inside
      ? quick
      : [...quick.slice(0, 2), { id: 'trip', label: t('nav.trip'), icon: 'plane' as const }],
    onSelect(id: string) {
      if (id === 'trip') open({ kind: 'trip' });
      if (!trip) return;
      const params = { tripId: trip.record.id };
      const day = match?.search.day ?? openingDay(trip);
      if (id === 'stop') open({ kind: 'stop', trip, day });
      if (id === 'idea') open({ kind: 'stop', trip });
      if (id === 'expense') open({ kind: 'expense', trip });
      if (id === 'task')
        void navigate({
          to: '/$tripId',
          params,
          search: { view: 'list', add: true },
          ...(match &&
            match.search.view !== 'list' && { viewTransition: pageTransitionTo('forward') }),
        });
    },
  };

  if (match)
    return (
      <Dock
        key="trip"
        pages={tripViews.map((value) => ({ value, label: t(`trip.${value}`) }))}
        value={match.search.view}
        onValueChange={(view) =>
          void navigate({
            to: '/$tripId',
            params: match.params,
            search: (before) => ({ day: before.day, view }),
            replace: true,
            viewTransition: pageTransitionTo(
              tripViews.indexOf(view) > tripViews.indexOf(match.search.view) ? 'forward' : 'back',
            ),
          })
        }
        {...(inside ? { add } : {})}
        labels={labels}
      />
    );
  return (
    <Dock
      key="home"
      pages={[
        { value: '/', label: t('home.title') },
        { value: '/settings', label: t('settings.title') },
      ]}
      value={path.endsWith('/settings') ? '/settings' : '/'}
      onValueChange={(to: '/' | '/settings') =>
        void navigate({ to, viewTransition: pageTransitionTo('none') })
      }
      add={add}
      labels={labels}
    />
  );
}
