import { createFileRoute } from '@tanstack/react-router';
import { ReaderPage } from '../ui/reader';

export const Route = createFileRoute('/$pageId')({
  validateSearch: ({
    mark,
    find,
  }: Record<string, unknown>): { mark?: string | undefined; find?: string | undefined } => ({
    mark: typeof mark === 'string' ? mark : undefined,
    // A number in the address arrives as one.
    find: typeof find === 'string' || typeof find === 'number' ? `${find}` : undefined,
  }),
  component: function Page() {
    const { pageId } = Route.useParams();
    return <ReaderPage key={pageId} {...Route.useSearch()} id={pageId} />;
  },
});
