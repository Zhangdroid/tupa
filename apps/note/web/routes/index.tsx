import { createFileRoute } from '@tanstack/react-router';
import { Home, type Look } from '../app/home';

export const Route = createFileRoute('/')({
  // In the address, so that the way back from a note leads to what was found.
  validateSearch: ({ q }: Record<string, unknown>): Look => ({
    q: (typeof q === 'string' || typeof q === 'number') && q !== '' ? String(q) : undefined,
  }),
  component: function Notes() {
    return <Home look={Route.useSearch()} />;
  },
});
