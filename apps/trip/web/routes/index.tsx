import { createFileRoute } from '@tanstack/react-router';
import { Home } from '../ui/home/home';

export const Route = createFileRoute('/')({
  // The zone of a trip that this person has just joined through an invitation.
  validateSearch: (search: Record<string, unknown>): { join?: string } =>
    typeof search.join === 'string' ? { join: search.join } : {},
  component: Home,
});
