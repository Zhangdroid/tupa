import { createFileRoute } from '@tanstack/react-router';
import { ReaderPage } from '../reader';

export const Route = createFileRoute('/$bookId_/read')({
  component: function Page() {
    const { bookId } = Route.useParams();
    return <ReaderPage key={bookId} id={bookId} />;
  },
});
