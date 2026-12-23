import { calm, Card, enterPart, Grow, Icon, leavePart, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { useEffect, useState } from 'react';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { saveStop } from '../core/actions';
import { today } from '../core/time';
import { kindOf, type IdeaRecord, type TripView } from '../core/model';
import { SightText, useIdeaSight, useNear } from '../plan/sight';

/**
 * Places and plans without a day, one line for each. Opened, a card shows the sight and says more
 * about it, and one tap on a day puts it there.
 */
export function Ideas({
  trip,
  onOpen,
  onAdd,
}: {
  trip: TripView;
  onOpen: (idea: IdeaRecord) => void;
  onAdd: () => void;
}) {
  const t = useTranslations('ideas');
  const all = useTranslations();
  const [opened, setOpened] = useState<string>();
  if (!trip.ideas.length)
    return (
      <Card>
        {trip.readOnly ? (
          <Empty title={all('trip.nothingYet')} />
        ) : (
          <Empty title={t('empty')} body={t('emptyBody')} action={t('add')} onAction={onAdd} />
        )}
      </Card>
    );
  // When one goes to a day, the others glide together.
  return (
    <Grow>
      <div className="ideas">
        {trip.ideas.map((idea) => (
          <Idea
            key={idea.id}
            trip={trip}
            idea={idea}
            open={opened === idea.id}
            onToggle={() => setOpened(opened === idea.id ? undefined : idea.id)}
            onEdit={() => onOpen(idea)}
          />
        ))}
      </div>
    </Grow>
  );
}

function Idea({
  trip,
  idea,
  open,
  onToggle,
  onEdit,
}: {
  trip: TripView;
  idea: IdeaRecord;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const { name, notes } = idea.payload;
  const kind = kindOf(idea.payload.kind);
  const words = [name, trip.destinations[0]?.name].filter(Boolean).join(', ');
  const plan = async (day: string, button: HTMLElement) => {
    const parts = [button.closest<HTMLElement>('.idea')!];
    try {
      await leavePart(parts);
      const input = { title: name, kind, day, time: undefined, notes };
      const { plan: added } = await saveStop(store, trip, input, { idea });
      toast(t('ideas.scheduled', { title: name, day: formats.day(day) }), {
        onUndo: () =>
          void store.write(trip.zoneId, [
            { kind: 'restore', id: idea.id },
            ...(added ? [{ kind: 'remove' as const, id: added }] : []),
          ]),
      });
    } catch {
      enterPart(parts);
      toast(t('common.saveFailed'));
    }
  };
  // A day that is over takes no more plans.
  const days = trip.readOnly
    ? []
    : trip.phase.kind === 'now'
      ? trip.days.filter(({ day }) => day >= today(trip.timeZone))
      : trip.days;
  const [head, near] = useNear<HTMLButtonElement>();
  const sight = useIdeaSight(idea, trip.destinations[0], near);
  const [shown, setShown] = useState(false);
  // The last one on the screen would open below its edge, as if nothing had happened.
  useEffect(() => {
    if (!open) return;
    const card = head.current!.closest('.idea')!;
    card.scrollIntoView({ behavior: calm() ? 'instant' : 'smooth', block: 'nearest' });
  }, [open, head]);
  return (
    <Card as="article" className="idea">
      <button
        type="button"
        className="idea-words"
        ref={head}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="stop-mark" data-pictured={(sight?.photo && shown) || undefined}>
          <KindIcon kind={kind} />
          {sight?.photo && (
            <img
              src={sight.photo.smallUrl}
              alt=""
              referrerPolicy="no-referrer"
              onLoad={() => setShown(true)}
            />
          )}
        </span>
        <span>
          <b>{name}</b>
          {notes && <small>{notes}</small>}
        </span>
        <span className="idea-more" aria-hidden="true">
          <Icon name="down" />
        </span>
      </button>
      {open && days.length > 0 && <p className="idea-when">{t('ideas.schedule')}</p>}
      {open && days.length > 0 && (
        <div className="idea-days" role="group" aria-label={t('ideas.day')}>
          {days.map(({ day, stops }) => (
            <button
              key={day}
              type="button"
              aria-label={`${formats.longDay(day)}, ${
                stops.length ? t('ideas.others', { count: stops.length }) : t('ideas.openDay')
              }`}
              onClick={(event) => void plan(day, event.currentTarget)}
            >
              <small>{formats.weekday(day)}</small>
              <b className="t-num">{Number(day.slice(8))}</b>
              {/* A dot for each plan, so an open day can be seen. */}
              <i aria-hidden="true">{'·'.repeat(Math.min(stops.length, 4))}</i>
            </button>
          ))}
        </div>
      )}
      {open && sight && (
        <div className="sight">
          {sight.photo && shown && (
            <img src={sight.photo.url} alt="" referrerPolicy="no-referrer" />
          )}
          <SightText sight={sight} />
        </div>
      )}
      {open && (
        <div className="idea-actions">
          {kind !== 'flight' && kind !== 'train' && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(words)}`}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="pin" />
              {t('ideas.map')}
            </a>
          )}
          {!trip.readOnly && (
            <button type="button" onClick={onEdit}>
              <Icon name="edit" />
              {t('common.edit')}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
