import { createFileRoute } from '@tanstack/react-router';
import { Places } from '../app/places';

export const Route = createFileRoute('/places')({ component: Places });
