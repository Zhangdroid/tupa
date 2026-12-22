import { Sheet } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Invitation } from '@tupa/app-web/share';
import { useSelf } from '../app/trips';
import type { TripView } from '../core/model';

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
    </Sheet>
  );
}
