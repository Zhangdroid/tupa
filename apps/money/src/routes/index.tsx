import { createFileRoute } from '@tanstack/react-router';
import { Home, lookOf } from '../app/home';

export const Route = createFileRoute('/')({
  validateSearch: lookOf,
  component: function Money() {
    return <Home look={Route.useSearch()} />;
  },
});
