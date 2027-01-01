import { createFileRoute } from '@tanstack/react-router';
import { HabitPage } from '../app/habit';

export const Route = createFileRoute('/$habitId')({
  component: function Habit() {
    const { habitId } = Route.useParams();
    // Each habit is a page of its own.
    return <HabitPage key={habitId} habitId={habitId} />;
  },
});
