import { createFileRoute } from '@tanstack/react-router';
import { Home, type Look } from '../app/home';
import { limits } from '../core/model';

const looks = ['read', 'loved', 'marked'] as const;
export const Route = createFileRoute('/')({
  validateSearch: ({ show, only, q }: Record<string, unknown>): Look => ({
    show: looks.find((one) => one === show),
    only: limits.find((one) => one === Number(only)),
    q: q === undefined || q === '' ? undefined : String(q),
  }),
  component: () => <Home look={Route.useSearch()} />,
});
