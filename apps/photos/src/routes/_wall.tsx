import { createFileRoute } from '@tanstack/react-router';
import { Home, type Look } from '../app/home';

/** The wall stays where it is while a photo of it is open. */
export const Route = createFileRoute('/_wall')({
  validateSearch: ({ show, q }: Record<string, unknown>): Look => ({
    ...(show === 'favorites' || show === 'films' || show === 'unplaced' ? { show } : {}),
    ...(typeof q === 'string' && q ? { q } : {}),
  }),
  component: function Wall() {
    return <Home look={Route.useSearch()} />;
  },
});
