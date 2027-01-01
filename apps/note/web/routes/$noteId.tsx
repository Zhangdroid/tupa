import { createFileRoute } from '@tanstack/react-router';
import { NotePage, pageOf } from '../ui/note';

export const Route = createFileRoute('/$noteId')({
  component: function Note() {
    const { noteId } = Route.useParams();
    // Each note is a page of its own, also when one leads to the next.
    return <NotePage key={pageOf(noteId)} noteId={noteId} />;
  },
});
