import { createFileRoute } from '@tanstack/react-router';
import { Viewer } from '../ui/viewer';

export const Route = createFileRoute('/_wall/$photoId')({
  component: function Photo() {
    const { photoId } = Route.useParams();
    return <Viewer id={photoId} look={Route.useSearch()} />;
  },
});
