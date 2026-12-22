import { createFileRoute } from '@tanstack/react-router';
import { Home } from '../home/home';

export const Route = createFileRoute('/')({
  /** The trip shown when coming back from one. */
  validateSearch: ({ at }: Record<string, unknown>): { at?: string } =>
    typeof at === 'string' ? { at } : {},
  component: Home,
});
