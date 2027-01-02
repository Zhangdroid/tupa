import { Loading } from '@tupa/app-web/feedback';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Brand, useAccount } from '@tupa/account/react';
import { PageSwitch } from '@tupa/controls';
import { useEffect } from 'react';
import { useDataMessages } from '../core/data/messages';
import { DataPage, type Filter } from '../ui/data/page';
import { useHasStep } from '../core/data/step';
import { Footer } from '../ui/frame';

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export const Route = createFileRoute('/data')({
  // In the address, so that the way back leads from a trip to everything, and a reload stays.
  validateSearch: (search: Record<string, unknown>): Filter => {
    const { who } = search;
    return {
      kind: text(search.kind),
      who: who === 'people' || who === 'apps' ? who : undefined,
      reader: text(search.reader),
      inside: text(search.inside),
      bin: search.bin === true || undefined,
      q: text(search.q)?.slice(0, 256),
      by: search.by === 'size' || search.by === 'changed' ? search.by : undefined,
    };
  },
  component: Data,
});

function Data() {
  const { back, loading } = useDataMessages();
  const { state } = useAccount();
  const navigate = useNavigate();
  const filter = Route.useSearch();
  const hasStep = useHasStep();
  const signedOut = state.status === 'signed-out';
  useEffect(() => {
    if (signedOut) void navigate({ to: '/', replace: true });
  }, [navigate, signedOut]);
  return (
    <PageSwitch id={state.status === 'signed-in' ? 'data' : null}>
      {!signedOut && state.status !== 'signed-in' && <Loading message={loading} />}
      {state.status === 'signed-in' && (
        <div className="ta-page">
          <Brand>
            <Link to="/" className="th-back">
              {back}
            </Link>
          </Brand>
          <DataPage
            user={state.user.id}
            filter={filter}
            onFilter={(search) =>
              void navigate({
                to: '/data',
                search,
                // What is open gives way. Choosing a kind is no step to go back through. Looking inside a trip or the bin is.
                replace:
                  hasStep ||
                  (search.inside === filter.inside &&
                    search.bin === filter.bin &&
                    search.by === filter.by),
                resetScroll: false,
                // The bin is another page. The wall goes for it and comes back.
                viewTransition: search.bin !== filter.bin || search.by !== filter.by,
              })
            }
          />
          <Footer />
        </div>
      )}
    </PageSwitch>
  );
}
