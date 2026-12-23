import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Brand, useAccount } from '@tupa/account/react';
import { PageSwitch } from '@tupa/controls';
import { useEffect } from 'react';
import { useDataMessages } from '../data/messages';
import { Footer } from '../frame';
import { ServerPage } from '../server/page';
import { useServerStatus } from '../server/status';

export const Route = createFileRoute('/server')({ component: Server });

function Server() {
  const { back } = useDataMessages();
  const { state } = useAccount();
  const navigate = useNavigate();
  const { isAdmin, status, problems, failed, refresh, forget } = useServerStatus();
  const outside = state.status === 'signed-out' || (state.status === 'signed-in' && !isAdmin);
  useEffect(() => {
    if (outside) void navigate({ to: '/', replace: true });
  }, [navigate, outside]);
  // The page appears once, with the answer, so nothing in it jumps.
  const ready = isAdmin && (status || failed);
  return (
    <PageSwitch id={ready ? 'server' : null}>
      {ready && (
        <div className="ta-page">
          <Brand>
            <Link to="/" className="th-back">
              {back}
            </Link>
          </Brand>
          <ServerPage status={status} problems={problems} onRefresh={refresh} onForget={forget} />
          <Footer />
        </div>
      )}
    </PageSwitch>
  );
}
