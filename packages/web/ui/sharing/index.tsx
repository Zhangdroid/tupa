import { isDemo } from '@tupa/account/demo';
import { useAccount } from '@tupa/account/react';
import { Button, Segmented, toast } from '@tupa/controls';
import type { MemberRole, ZoneMember } from '@tupa/schemas/members';
import type { TupaClient } from '@tupa/sdk';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { encode } from 'uqr';
import { useDays, useTranslations } from '../../core/i18n';
import { useRecords, useSnapshot } from '../../core/records';

export type { MemberRole, ZoneMember };

/** What the reader may do in a zone. Their own zones have no entry. */
export function useSharing() {
  const { state } = useAccount();
  const { zones } = useSnapshot();
  const me = state.status === 'signed-in' ? state.user.id : undefined;
  return useMemo(() => ({ me, zones }), [me, zones]);
}

/** The client, where people can be invited: on a server, not in the examples. */
function useServer(): TupaClient | undefined {
  const { account, state } = useAccount();
  return state.status === 'signed-in' ? account?.client : undefined;
}

/** Everyone with access to a zone. Nothing while nobody else has it, or without a connection. */
export function useMembers(zoneId: string) {
  const client = useServer();
  const { me } = useSharing();
  const [members, setMembers] = useState<readonly ZoneMember[]>([]);
  const [isKnown, setIsKnown] = useState(false);
  const load = useCallback(async () => {
    if (!client) return;
    // An older server has no members, and without a connection the people of the trip still show.
    const { items } = await client.members(zoneId).catch(() => ({ items: [] }));
    setMembers(items.length > 1 ? items : []);
    setIsKnown(items.length > 0);
  }, [client, zoneId]);
  useEffect(() => void load(), [load]);
  return {
    members,
    /** Whether the server has told who is in it. */
    isKnown,
    own: members.find(({ id }) => id === me),
    async setRole(id: string, role: MemberRole) {
      await client!.setRole(zoneId, id, role);
      await load();
    },
    async remove(id: string) {
      await client!.removeMember(zoneId, id);
      if (id !== me) await load();
    },
  };
}

interface Link {
  id: string;
  link: string;
  role: MemberRole;
  expires: number;
}
/** The server shows a link once, so this tab keeps it. Closing the tab forgets it. */
const place = (zoneId: string, role: MemberRole) => `tupa.invite.${zoneId}.${role}`;
const kept = (zoneId: string, role: MemberRole) => {
  const link = JSON.parse(sessionStorage.getItem(place(zoneId, role)) ?? 'null') as Link | null;
  return link && link.expires > Date.now() ? link : undefined;
};

export interface InvitationProps {
  zoneId: string;
  /** The record that stands for the whole zone. Nobody who joins can delete it. */
  recordId: string;
  /** What people read before they join. */
  label: string;
  /** The path of the app, such as `trip`. */
  app: string;
  /** Runs before the first link is made, for example to write down who the owner is. */
  prepare?: () => Promise<void>;
}

/**
 * One link that brings people into a zone. They need no account before: the link makes them one on
 * this server, and it shows them nothing but this zone.
 */
export function Invitation({ zoneId, recordId, label, app, prepare }: InvitationProps) {
  const t = useTranslations('invite');
  const dates = useDays();
  const store = useRecords();
  const client = useServer();
  const [role, setRole] = useState<MemberRole>('edit');
  const [link, setLink] = useState<Link>();
  const [state, setState] = useState<'making' | 'ready' | 'off' | 'failed'>('making');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!client) return;
    let current = true;
    const make = async () => {
      const known = kept(zoneId, role);
      if (known) return known;
      setState('making');
      await prepare?.();
      // A trip that was made a moment ago may not be on the server yet.
      await store.sync();
      const made = await client.invite(zoneId, { role, label, app, recordId });
      sessionStorage.setItem(place(zoneId, role), JSON.stringify(made));
      return made;
    };
    make().then(
      (made) => {
        if (!current) return;
        setLink(made);
        setState('ready');
      },
      () => current && setState('failed'),
    );
    return () => {
      current = false;
    };
    // `prepare` and the label only matter when a link is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, zoneId, recordId, role, attempt]);

  if (!client) return <p className="a-invite-none">{t('noServer')}</p>;

  const shown = state === 'ready' ? link : undefined;
  const again = () => setAttempt((before) => before + 1);
  const copy = async () => {
    await navigator.clipboard.writeText(shown!.link);
    toast(t('copied'));
  };
  const send = async () => {
    try {
      await navigator.share({ title: label, text: t('message', { label }), url: shown!.link });
    } catch (error) {
      // Closing the share sheet is an answer too.
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy();
    }
  };
  const end = async () => {
    const { items } = await client.invites(zoneId);
    for (const { id } of items) await client.revokeInvite(zoneId, id);
    for (const one of ['edit', 'view'] as const) sessionStorage.removeItem(place(zoneId, one));
    setLink(undefined);
    setState('off');
  };
  const canSend = 'share' in navigator;
  return (
    <div className="a-invite">
      <p>{t('body', { label })}</p>
      {isDemo && <p className="a-invite-none">{t('demo')}</p>}
      <div className="a-invite-code" data-state={state}>
        {link && <QrCode text={link.link} label={t('code')} />}
        {(state === 'off' || state === 'failed') && (
          <div className="arrive">
            <p role="status">{t(state)}</p>
            <Button onClick={again}>{t(state === 'off' ? 'another' : 'retry')}</Button>
          </div>
        )}
      </div>
      <Segmented<MemberRole>
        aria-label={t('role')}
        items={[
          { value: 'edit', label: t('edit') },
          { value: 'view', label: t('view') },
        ]}
        value={role}
        onValueChange={setRole}
      />
      <div className="a-invite-actions">
        {canSend && (
          <Button disabled={!shown} onClick={() => void copy()}>
            {t('copy')}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={!shown}
          onClick={() => void (canSend ? send() : copy())}
        >
          {t(canSend ? 'send' : 'copy')}
        </Button>
      </div>
      <p className="a-invite-note">
        {shown
          ? t('until', { day: dates.short(new Date(shown.expires).toISOString().slice(0, 10)) })
          : '\u00a0'}{' '}
        {shown && (
          <button type="button" onClick={() => void end().catch(() => toast(t('failed')))}>
            {t('end')}
          </button>
        )}
      </p>
    </div>
  );
}

/** Dark on white in both themes, because cameras expect it. */
function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = useMemo(() => encode(text, { ecc: 'M', border: 0 }), [text]);
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={path} />
    </svg>
  );
}
