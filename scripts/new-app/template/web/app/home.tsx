import { useSheets } from '@tupa/app-web/form';
import { HomePage, WaitingForRecords } from '@tupa/app-web/home';
import { useDays, useTranslations } from '@tupa/app-web/i18n';
import { useFirstRead, useSnapshot } from '@tupa/app-web/records';
import { SceneSlot } from '@tupa/app-web/scene';
import { today } from '@tupa/app-web/time';
import { Button, Card, Grow } from '@tupa/controls';
import { useMemo } from 'react';
import { byDay, readItems } from '../core/model';
import { ItemForm } from './item-form';

export function Home() {
  const t = useTranslations();
  const days = useDays();
  const show = useSheets();
  const snapshot = useSnapshot();
  const { records } = snapshot;
  const items = useMemo(() => readItems(records), [records]);
  const known = useFirstRead(snapshot, items.length > 0);
  const now = today();

  return (
    <HomePage title={items.length ? t('home.title') : undefined} door={known && !items.length}>
      {items.length ? (
        // What is added or deleted makes room for itself, and the rest glides to its new place.
        <Grow>
          <div className="days">
            {/* Every app greets with something true. Replace this line with yours. */}
            <p className="t-lead">
              {t.rich('home.count', {
                count: items.filter((item) => item.day === now).length,
                b: (text) => <b>{text}</b>,
              })}
            </p>
            {byDay(items).map(({ day, items }) => (
              <section key={day}>
                <h2 className="t-heading">{days.relative(day) ?? days.long(day)}</h2>
                {items.map((item) => (
                  <Card key={item.id}>
                    <button
                      type="button"
                      onClick={() => show((sheet) => <ItemForm {...sheet} item={item} />)}
                    >
                      <b>{item.title}</b>
                      {item.notes && <span>{item.notes}</span>}
                    </button>
                  </Card>
                ))}
              </section>
            ))}
          </div>
        </Grow>
      ) : !known ? (
        <WaitingForRecords />
      ) : (
        <div className="none">
          <SceneSlot scene="arch" />
          <div data-quiet>
            <h1 className="t-title">{t('home.empty')}</h1>
            <p>{t('home.emptyBody')}</p>
            <Button variant="primary" onClick={() => show((sheet) => <ItemForm {...sheet} />)}>
              {t('nav.item')}
            </Button>
          </div>
        </div>
      )}
    </HomePage>
  );
}
