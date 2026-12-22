import { Link } from '@tanstack/react-router';
import { Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { MouseEvent } from 'react';
import { useFormats } from '../app/format';
import type { TripViewName } from '../app/dock';
import type { TripView } from '../core/model';

/**
 * The rest of the trip beside its days. Each shows what is in it, not only its name. `view` is the
 * page that is open. `onOpen` opens another one with its transition.
 */
export function Tiles({
  trip,
  view: open,
  onOpen,
}: {
  trip: TripView;
  view: TripViewName;
  onOpen: (view: TripViewName) => void;
}) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const { budgetMinor, currency } = trip.details;
  const spent = new Map<string, number>();
  for (const { payload } of trip.purchases) {
    const { currency: code, totalMinor } = payload.purchase;
    spent.set(code, (spent.get(code) ?? 0) + Number(totalMinor));
  }
  const main = currency && spent.has(currency) ? currency : spent.keys().next().value;
  const total = main ? spent.get(main)! : 0;
  const waiting = trip.tasks.filter((task) => !task.payload.done);
  const to = (view: 'ideas' | 'money' | 'list') => ({
    to: '/$tripId' as const,
    params: { tripId: trip.record.id },
    search: { view },
    onClick: (event: MouseEvent) => {
      // A new tab or window opens as usual.
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onOpen(view);
    },
    'aria-current': open === view ? ('page' as const) : undefined,
  });
  return (
    <div className="tiles" data-chosen={open !== 'plan' || undefined}>
      <Card className="tile">
        <Link {...to('money')}>
          <span>
            <Icon name="coin" />
            {t('money')}
          </span>
          <b className="t-num">{main ? formats.sum(total, main) : '–'}</b>
          {!main && <em>{t('noExpenses')}</em>}
          {main && budgetMinor && main === currency ? (
            <i className="budget" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (total / budgetMinor) * 100)}%` }} />
            </i>
          ) : null}
        </Link>
      </Card>
      <Card className="tile">
        <Link {...to('ideas')}>
          <span>
            <Icon name="idea" />
            {t('ideas')}
          </span>
          <b>{trip.ideas.length || '–'}</b>
          <em>{trip.ideas[0]?.payload.name ?? t('noIdeas')}</em>
        </Link>
      </Card>
      <Card className="tile">
        <Link {...to('list')}>
          <span>
            <Icon name="list" />
            {t('list')}
          </span>
          <b className="t-num">
            {trip.tasks.length ? `${trip.tasks.length - waiting.length}/${trip.tasks.length}` : '–'}
          </b>
          <em>{waiting[0]?.payload.title ?? t(trip.tasks.length ? 'tasksDone' : 'noTasks')}</em>
        </Link>
      </Card>
    </div>
  );
}
