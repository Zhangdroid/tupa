import { useMatch } from '@tanstack/react-router';
import { Dock } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useEffect, useState } from 'react';
import { useForms } from '../forms/sheets';
import { openingDay } from '../core/model';
import { useTrip, useTrips, useTripsKnown } from './trips';
import { dayInView, DayRail } from '../plan/day-rail';

export const tripViews = ['plan', 'ideas', 'money', 'list'] as const;
/** The map lies over the plan. */
export const pages = [...tripViews, 'map'] as const;
export type PageName = (typeof pages)[number];
export type TripViewName = (typeof tripViews)[number];

/** One button to add things. It knows which trip and which part of it is open. On a trip, its days float beside it. */
export function AppDock() {
  const t = useTranslations();
  const open = useForms();
  const match = useMatch({ from: '/$tripId', shouldThrow: false });
  const home = useMatch({ from: '/', shouldThrow: false });
  const inside = useTrip(match?.params.tripId);
  const labels = {
    navigation: t('nav.label'),
    add: t('nav.add'),
    close: t('common.close'),
    undo: t('common.undo'),
  };

  // On the first screen, adding goes to the trip that is under way.
  const [first] = useTrips();
  const now = useTrip(first?.phase.kind === 'now' ? first.record.id : undefined);
  const trip = inside ?? (now?.readOnly ? undefined : now);
  const start = () => {
    if (!trip) return open({ kind: 'trip' });
    const day = inside ? dayInView(inside) : openingDay(trip);
    // Whoever looks at the ideas or at the money adds to them.
    if (match?.search.view === 'ideas') open({ kind: 'add', trip });
    else if (match?.search.view === 'money') open({ kind: 'add', trip, as: 'expense' });
    else if (match?.search.view === 'list') open({ kind: 'add', trip, day, as: 'task' });
    else open({ kind: 'add', trip, day, home: !inside });
  };
  // Pressed before the trips are here, it opens as soon as it knows where to add.
  const known = useTripsKnown();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || !known) return;
    setAsked(false);
    start();
  });
  // One sheet adds everything, so there is nothing to choose before it opens.
  const add = {
    title: t('nav.add'),
    items: [{ id: 'add', label: t('nav.add'), icon: 'plus' as const }],
    onSelect: () => (known ? start() : setAsked(true)),
  };

  // The trip of an invitation is still on its way.
  if (home?.search.join && !known) return null;
  // The map takes the whole screen. The glass of the button would lie over it.
  if (match?.search.view === 'map') return null;
  return (
    <>
      {inside && match?.search.view === 'plan' && <DayRail key={inside.record.id} trip={inside} />}
      <Dock {...(!match || (inside && !inside.readOnly) ? { add } : {})} labels={labels} />
    </>
  );
}
