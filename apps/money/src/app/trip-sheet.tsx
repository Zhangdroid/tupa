import { Button, Sheet } from '@tupa/controls';
import type { OpenSheet } from '@tupa/app-web/form';
import { useDays, useTranslations } from '@tupa/app-web/i18n';
import type { Line } from '../core/model';
import { useWords } from './book';

/** An expense of a trip. It is changed in Trip, which knows who shares it. */
export function TripSheet({
  line,
  own,
  open,
  onClose,
}: OpenSheet & {
  line: Line;
  /** The part in the currency of the sums, when the trip was in another one. */
  own?: string | undefined;
}) {
  const t = useTranslations('trip');
  const days = useDays();
  const words = useWords();
  const { tripId, tripTitle, total, payer, people } = line.trip!;
  const money = (minor: number) => words.money(minor, line.currency);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={words.name(line)}
      footer={
        <Button variant="primary" href={`/trip/${tripId}?view=money`}>
          {t('open')}
        </Button>
      }
    >
      <dl className="m-facts">
        <div>
          <dt>{t(people > 1 ? 'part' : 'cost')}</dt>
          <dd>
            <b>{own ?? money(line.minor)}</b>
            {own && <span>{money(line.minor)}</span>}
          </dd>
        </div>
        {people > 1 && (
          <div>
            <dt>{t('total')}</dt>
            <dd>{t('shared', { amount: money(total), count: people })}</dd>
          </div>
        )}
        {payer && (
          <div>
            <dt>{t('payer')}</dt>
            <dd>{payer}</dd>
          </div>
        )}
        <div>
          <dt>{t('day')}</dt>
          <dd>{days.long(line.day)}</dd>
        </div>
        <div>
          <dt>{t('trip')}</dt>
          <dd>{tripTitle}</dd>
        </div>
      </dl>
    </Sheet>
  );
}
