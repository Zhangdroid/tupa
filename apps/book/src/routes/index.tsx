import { createFileRoute } from '@tanstack/react-router';
import { Home } from '../app/home';
import { isState, type State } from '../core/model';

export const Route = createFileRoute('/')({
  /** What someone looks for, so that it is still there when they come back from a book. */
  validateSearch: ({
    q,
    only,
  }: Record<string, unknown>): { q?: string | undefined; only?: State | undefined } => ({
    ...(typeof q === 'string' && q && { q }),
    ...(isState(only) && { only }),
  }),
  component: function Page() {
    const { q = '', only } = Route.useSearch();
    return <Home query={q} only={only} />;
  },
});
