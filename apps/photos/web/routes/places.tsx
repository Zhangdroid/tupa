import { createFileRoute } from '@tanstack/react-router';
import { Places } from '../ui/places';

export const Route = createFileRoute('/places')({ component: Places });
