import { SceneSlot } from '@tupa/app-web/scene';
import { useSheets } from '@tupa/app-web/form';
import { useDays, useTranslations } from '@tupa/app-web/i18n';
import { SyncNote } from '@tupa/app-web/parts';
import { useSnapshot } from '@tupa/app-web/records';
import { Avatar, SettingsSheet } from '@tupa/app-web/settings';
import { today } from '@tupa/app-web/time';
import { Button, Card } from '@tupa/controls';
import { useMemo } from 'react';
import { byDay, readItems } from '../core/model';
import { ItemForm } from './item-form';

export function Home() {
  const t = useTranslations();
  const days = useDays();
  const show = useSheets();
  const { records } = useSnapshot();
  const items = useMemo(() => readItems(records), [records]);
  const now = today();

  return (
    <div className="home">
      <header data-page>
        <div>
          <p>{days.long(now)}</p>
          <h1 className="t-title">{t('home.title')}</h1>
        </div>
        <Avatar onClick={() => show((sheet) => <SettingsSheet {...sheet} />)} />
      </header>
      {items.length ? (
        <div className="days" data-page>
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
      ) : (
        <div className="none">
          <SceneSlot scene="arch" />
          <div data-quiet data-page>
            <h2 className="t-title">{t('home.empty')}</h2>
            <p>{t('home.emptyBody')}</p>
            <Button variant="primary" onClick={() => show((sheet) => <ItemForm {...sheet} />)}>
              {t('nav.item')}
            </Button>
          </div>
        </div>
      )}
      <SyncNote />
    </div>
  );
}
