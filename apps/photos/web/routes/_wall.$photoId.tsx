import { createFileRoute } from '@tanstack/react-router';
import { createPortal } from 'react-dom';
import { Viewer } from '../ui/viewer';

export const Route = createFileRoute('/_wall/$photoId')({
  component: function Photo() {
    const { photoId } = Route.useParams();
    // The wall's glass controls are drawn above the page on a separate canvas.
    // Keep the viewer above both for the entire transition.
    const viewer = <Viewer id={photoId} look={Route.useSearch()} />;
    return typeof document === 'undefined' ? viewer : createPortal(viewer, document.body);
  },
});
