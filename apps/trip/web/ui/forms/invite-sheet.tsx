import { Button, Sheet, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Invitation } from '@tupa/app-web/share';
import { useEffect, useState } from 'react';
import { useSelf } from '../trips';
import { copyLink } from '../../core/link';
import type { TripView } from '../../core/model';

export function InviteSheet({
  open,
  onClose,
  trip,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
}) {
  const t = useTranslations('invite');
  const store = useRecords();
  const self = useSelf();
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <Invitation
        app="trip"
        zoneId={trip.zoneId}
        recordId={trip.record.id}
        label={trip.title}
        prepare={async () => {
          // "Me" would be someone else for everyone who joins.
          const me = trip.me;
          if (!me || me.payload.member) return;
          await store.write(trip.zoneId, [{ kind: 'update', id: me.id, ...(await self(me)) }]);
        }}
      />
      <Copy trip={trip} />
    </Sheet>
  );
}

/** For someone who wants the plan and not the company. */
function Copy({ trip }: { trip: TripView }) {
  const t = useTranslations('copy');
  // It is ready before the tap, because Safari only copies right after one.
  const [url, setUrl] = useState<string>();
  const [large, setLarge] = useState(false);
  useEffect(() => {
    let current = true;
    copyLink(trip).then(
      (made) => current && setUrl(made),
      () => current && setLarge(true),
    );
    return () => {
      current = false;
    };
  }, [trip]);
  const canSend = 'share' in navigator;
  const send = async () => {
    try {
      if (canSend) return await navigator.share({ title: trip.title, url: url! });
    } catch (error) {
      // Closing the share sheet is an answer too.
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
    await navigator.clipboard.writeText(url!);
    toast(t('copied'));
  };
  return (
    <section className="send-copy">
      <h3 className="t-heading">{t('title')}</h3>
      <p>{t(large ? 'large' : 'body')}</p>
      {!large && (
        <Button disabled={!url} onClick={() => void send()}>
          {t(canSend ? 'send' : 'button')}
        </Button>
      )}
    </section>
  );
}
