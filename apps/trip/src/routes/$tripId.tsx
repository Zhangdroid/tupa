import { createFileRoute } from '@tanstack/react-router';
import { tripViews, type TripViewName } from '../app/dock';
import { Trip } from '../trip/trip';

export const Route = createFileRoute('/$tripId')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { view: TripViewName; day?: string | undefined; add?: true } => ({
    view: tripViews.find((view) => view === search.view) ?? 'plan',
    ...(typeof search.day === 'string' ? { day: search.day } : {}),
    // Puts the cursor in the field of the list.
    ...(search.add ? { add: true } : {}),
  }),
  component: () => <Trip key={Route.useParams().tripId} />,
});
