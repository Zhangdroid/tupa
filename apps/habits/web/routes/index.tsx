import { createFileRoute } from '@tanstack/react-router';
import { Home } from '../ui/home';

export const Route = createFileRoute('/')({
  component: Home,
});
