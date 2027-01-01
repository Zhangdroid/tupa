import { createFileRoute } from '@tanstack/react-router';
import { Home, type Look, type Show } from '../app/home';

const shows: ReadonlySet<unknown> = new Set(['albums', 'favorites', 'films', 'unplaced']);

/** The wall stays where it is while a photo of it is open. */
export const Route = createFileRoute('/_wall')({
  validateSearch: ({ show, album, q }: Record<string, unknown>): Look => ({
    ...(shows.has(show) ? { show: show as Show } : {}),
    ...(typeof album === 'string' && album ? { album } : {}),
    ...(typeof q === 'string' && q ? { q } : {}),
  }),
  component: function Wall() {
    return <Home look={Route.useSearch()} />;
  },
});
