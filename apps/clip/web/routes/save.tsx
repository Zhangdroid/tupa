import { createFileRoute } from '@tanstack/react-router';
import { SavePage } from '../app/hand-over';

export const Route = createFileRoute('/save')({ component: SavePage });
