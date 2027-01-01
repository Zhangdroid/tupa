import { createFileRoute } from '@tanstack/react-router';
import { pages, type PageName } from '../ui/dock';
import { Trip } from '../ui/trip/trip';

export const Route = createFileRoute('/$tripId')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { view: PageName; day?: string | undefined } => ({
    view: pages.find((view) => view === search.view) ?? 'plan',
    ...(typeof search.day === 'string' ? { day: search.day } : {}),
  }),
  component: () => <Trip key={Route.useParams().tripId} />,
});
