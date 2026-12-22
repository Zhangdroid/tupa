import { Button } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { KindIcon } from '../app/kinds';
import { kindOf, type IdeaRecord, type TripView } from '../core/model';

export function Ideas({
  trip,
  onOpen,
  onSchedule,
  onAdd,
}: {
  trip: TripView;
  onOpen: (idea: IdeaRecord) => void;
  onSchedule: (idea: IdeaRecord) => void;
  onAdd: () => void;
}) {
  const t = useTranslations('ideas');
  if (!trip.ideas.length)
    return <Empty title={t('empty')} body={t('emptyBody')} action={t('add')} onAction={onAdd} />;
  return (
    <ul className="ideas">
      {trip.ideas.map((idea) => (
        <li key={idea.id}>
          <button type="button" className="idea" onClick={() => onOpen(idea)}>
            <KindIcon kind={kindOf(idea.payload.kind)} />
            <span>
              <b>{idea.payload.name}</b>
              {idea.payload.notes && <small>{idea.payload.notes}</small>}
            </span>
          </button>
          {trip.days.length > 0 && (
            <Button variant="ghost" onClick={() => onSchedule(idea)}>
              {t('schedule')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
