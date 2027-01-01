import { createFileRoute } from '@tanstack/react-router';
import { Home, lookOf } from '../ui/home';

export const Route = createFileRoute('/')({
  validateSearch: lookOf,
  component: function Money() {
    return <Home look={Route.useSearch()} />;
  },
});
