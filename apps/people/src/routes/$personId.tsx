import { createFileRoute } from '@tanstack/react-router';
import { PersonPage } from '../app/person';

export const Route = createFileRoute('/$personId')({
  component: function Person() {
    const { personId } = Route.useParams();
    // Each person is a page of their own.
    return <PersonPage key={personId} personId={personId} />;
  },
});
