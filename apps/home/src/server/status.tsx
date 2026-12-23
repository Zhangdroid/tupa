import { SettingLine, useAccount } from '@tupa/account/react';
import { Icon, type IconName, Sheet } from '@tupa/controls';
import type { ServerServiceId, ServerStatus } from '@tupa/schemas/server-status';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useWords } from '../data/words';
import { useMessages } from '../messages';

const icons: Record<ServerServiceId, IconName> = {
  photos: 'photo',
  places: 'pin',
  weather: 'weather',
  landmarks: 'arch',
  rates: 'coin',
  flights: 'plane',
  model: 'chip',
  assistants: 'talk',
};

/** Kept for the next visit to this page, so it is there from the first frame. */
let last: { user: string; status: ServerStatus } | undefined;

/** Only the administrator learns this. Everyone else, and the demo, gets nothing. */
export function useServerStatus() {
  const { account, state } = useAccount();
  const user = state.status === 'signed-in' && state.user.admin ? state.user.id : undefined;
  const [status, setStatus] = useState(last?.user === user ? last?.status : undefined);
  useEffect(() => {
    if (!account || !user) return;
    let current = true;
    account.client.serverStatus().then(
      (value) => {
        last = { user, status: value };
        if (current) setStatus(value);
      },
      // Without a connection there is nothing true to say.
      () => current && setStatus(undefined),
    );
    return () => {
      current = false;
    };
  }, [account, user]);
  return { isAdmin: Boolean(user), status: user ? status : undefined };
}

/** What still fits: the account may allow more than the disk has, or the other way round. */
export const roomOf = ({ account, disk }: Pick<ServerStatus, 'account' | 'disk'>) =>
  Math.max(0, Math.min(account.quota - account.used, disk?.free ?? Infinity));

/** Above the greeting, and only when something needs the administrator. */
export function ServerNotice({
  status,
  onOpen,
}: {
  status: ServerStatus | undefined;
  onOpen: () => void;
}) {
  const text = useMessages().server;
  const issue = status?.issues[0];
  if (!issue) return null;
  return (
    <button type="button" className="th-notice" onClick={onOpen}>
      <Icon name="server" />
      <span>{text.issues[issue].title}</span>
      <Icon name="right" />
    </button>
  );
}

/** One quiet line at the end of the page while all is well. Its place is kept until it is known. */
export function ServerLine({
  status,
  onOpen,
}: {
  status: ServerStatus | undefined;
  onOpen: () => void;
}) {
  const text = useMessages().server;
  const words = useWords([]);
  return (
    <div className="th-server">
      {status && !status.issues.length && (
        <button type="button" onClick={onOpen}>
          <Icon name="server" />
          <span>{text.well(words.bytes(roomOf(status)))}</span>
          <Icon name="right" />
        </button>
      )}
    </div>
  );
}

export function ServerSheet({
  open,
  onClose,
  status,
}: {
  open: boolean;
  onClose: () => void;
  status: ServerStatus | undefined;
}) {
  const text = useMessages().server;
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={text.title}>
      {status && <Details status={status} />}
    </Sheet>
  );
}

const Details = ({ status }: { status: ServerStatus }) => {
  const text = useMessages().server;
  const words = useWords([]);
  const { place, issues, records, files, disk, account, services } = status;
  const size = words.bytes;
  const kept = (bytes: number, name: string | null, included: number | null) => (
    <>
      {name ? text.keptIn(size(bytes), name) : size(bytes)}
      {included !== null && <span>{text.included(size(included))}</span>}
    </>
  );
  const ready = services.filter(({ on }) => on);
  const missing = services.filter(({ on }) => !on).map(({ id }) => text.services[id]);
  return (
    <div className="th-status">
      {issues.map((issue) => (
        <div key={issue} className="th-issue">
          <h3>{text.issues[issue].title}</h3>
          <p>{text.issues[issue].advice}</p>
          {issue === 'account_low' && <Link to="/data">{text.openData}</Link>}
        </div>
      ))}
      <section>
        <SettingLine
          icon="server"
          lit={!issues.length}
          label={text.runs}
          detail={place in text.places ? text.places[place as keyof typeof text.places] : place}
        />
        {disk && (
          <SettingLine
            icon="computer"
            lit={!issues.includes('disk_low')}
            label={text.disk}
            detail={text.free(size(disk.free), size(disk.total))}
          />
        )}
        <SettingLine
          icon="photo"
          lit={!issues.includes('account_low')}
          label={text.yourFiles}
          detail={text.used(size(account.used), size(account.quota))}
        />
        {(files.included !== null || files.bytes !== account.used) && (
          <SettingLine
            icon="books"
            lit={files.state !== 'failing'}
            label={text.allFiles}
            detail={kept(files.bytes, files.name, files.included)}
          />
        )}
        {records.bytes !== null && (
          <SettingLine
            icon="notebook"
            lit={!issues.includes('records_low')}
            label={text.records}
            detail={kept(records.bytes, records.name, records.included)}
          />
        )}
      </section>
      <section>
        <h3>{text.connected}</h3>
        {ready.map(({ id, name }) => (
          <SettingLine
            key={id}
            icon={icons[id]}
            lit
            label={text.services[id]}
            detail={id === 'assistants' ? text.canConnect : name}
          />
        ))}
        {missing.length > 0 && <p className="th-hint">{text.missing(missing.join(' · '))}</p>}
      </section>
    </div>
  );
};
