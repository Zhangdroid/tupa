import { useTranslations } from '@tupa/app-web/i18n';
import { Icon, SearchField, Sheet } from '@tupa/controls';
import { useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { find, type Hit, meantWords } from '../core/find';
import { kindOf, type TripView } from '../core/model';
import type { FormRequest } from './sheets';

/** Looks for words in the whole trip. What is found opens on top, so the list is still there after. */
export function FindSheet({
  open,
  onClose,
  trip,
  show,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  show: (request: FormRequest) => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const words = useDeferredValue(text.trim());
  const direct = find(trip, words);
  const meant = words && !direct.length ? meantWords(trip, words) : undefined;
  const hits = meant ? find(trip, meant) : direct;

  const line = (hit: Hit) => {
    switch (hit.kind) {
      case 'plan': {
        const { day, record } = hit.stop;
        const { title, anytime, itineraryV1 } = record.payload;
        return {
          id: record.id,
          icon: <KindIcon kind={kindOf(itineraryV1.kind)} />,
          title,
          about: [formats.day(day), !anytime && formats.start(record)].filter(Boolean).join(' · '),
          onOpen: () => show({ kind: 'view', trip, view: hit.stop }),
        };
      }
      case 'idea':
        return {
          id: hit.idea.id,
          icon: <KindIcon kind={kindOf(hit.idea.payload.kind)} />,
          title: hit.idea.payload.name,
          about: t('trip.ideas'),
          onOpen: () => show({ kind: 'stop', trip, idea: hit.idea }),
        };
      case 'expense': {
        const { title, day, totalMinor, currency } = hit.purchase.payload.purchase;
        return {
          id: hit.purchase.id,
          icon: <Icon name="coin" />,
          title,
          about: `${formats.day(day)} · ${formats.money(totalMinor, currency)}`,
          onOpen: () => show({ kind: 'expense', trip, purchase: hit.purchase }),
        };
      }
      case 'task':
        return {
          id: hit.task.id,
          icon: <Icon name="check" />,
          title: hit.task.payload.title,
          about: t('trip.list'),
          onOpen: () => {
            onClose();
            void navigate({
              to: '/$tripId',
              params: { tripId: trip.record.id },
              search: { view: 'list' },
            });
          },
        };
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('find.title')}>
      <SearchField
        label={t('find.label')}
        clearLabel={t('find.clear')}
        value={text}
        onValueChange={setText}
        autoFocus
      />
      <div className="found" role="status">
        {meant && hits.length > 0 && (
          <p className="a-form-note">{t('find.meant', { words, meant })}</p>
        )}
        {hits.map((hit) => {
          const { id, icon, title, about, onOpen } = line(hit);
          return (
            <button key={id} type="button" className="line" onClick={onOpen}>
              <span className="stop-mark">{icon}</span>
              <span>
                <b>{title}</b>
                <small>{about}</small>
                {hit.why && <small>{hit.why}</small>}
              </span>
            </button>
          );
        })}
        {words && !hits.length && <p className="a-form-note">{t('find.none')}</p>}
      </div>
    </Sheet>
  );
}
