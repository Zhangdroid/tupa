import { createFileRoute } from '@tanstack/react-router';
import { BookPage } from '../app/book';

export const Route = createFileRoute('/$bookId')({
  component: function Page() {
    const { bookId } = Route.useParams();
    return <BookPage key={bookId} id={bookId} />;
  },
});
