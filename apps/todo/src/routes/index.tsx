import { createFileRoute } from '@tanstack/react-router';
import { Home } from '../app/home';

export const Route = createFileRoute('/')({
  /** What someone looks for, so that it is still there when they come back. */
  validateSearch: ({ q }: Record<string, unknown>): { q?: string | undefined } =>
    (typeof q === 'string' || typeof q === 'number') && q !== '' ? { q: String(q) } : {},
  component: function Page() {
    return <Home query={Route.useSearch().q ?? ''} />;
  },
});
