import { Card, Icon, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { useState } from 'react';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { saveStop } from '../core/actions';
import { kindOf, type IdeaRecord, type TripView } from '../core/model';

/** Places and plans without a day. Each gets its day in place. */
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
  const [opened, setOpened] = useState<string>();
  if (!trip.ideas.length)
    return (
      <Card>
        <Empty title={t('empty')} body={t('emptyBody')} action={t('add')} onAction={onAdd} />
      </Card>
    );
  return trip.ideas.map((idea) => (
    <Idea
      key={idea.id}
      trip={trip}
      idea={idea}
      open={opened === idea.id}
      onToggle={() => setOpened(opened === idea.id ? undefined : idea.id)}
      onEdit={() => onOpen(idea)}
    />
  ));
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
  const plan = async (day: string) => {
    try {
      await saveStop(store, trip, { title: name, kind, day, time: undefined, notes }, { idea });
      toast(t('ideas.scheduled', { title: name, day: formats.day(day) }));
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  return (
    <Card as="article" className="idea">
      <button type="button" className="idea-words" aria-expanded={open} onClick={onToggle}>
        <KindIcon kind={kind} />
        <span>
          <b>{name}</b>
          {notes && <small>{notes}</small>}
        </span>
        <span className="idea-more" aria-hidden="true">
          <Icon name="plus" />
        </span>
      </button>
      {open && trip.days.length > 0 && (
        <div className="idea-days" role="group" aria-label={t('ideas.day')}>
          {trip.days.map(({ day, stops }) => (
            <button
              key={day}
              type="button"
              aria-label={`${formats.longDay(day)}, ${
                stops.length ? t('ideas.others', { count: stops.length }) : t('ideas.openDay')
              }`}
              onClick={() => void plan(day)}
            >
              <small>{formats.weekday(day)}</small>
              <b className="t-num">{Number(day.slice(8))}</b>
              {/* A dot for each plan, so an open day can be seen. */}
              <i aria-hidden="true">{'·'.repeat(Math.min(stops.length, 4))}</i>
            </button>
          ))}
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
          <button type="button" onClick={onEdit}>
            <Icon name="edit" />
            {t('common.edit')}
          </button>
        </div>
      )}
    </Card>
  );
}
