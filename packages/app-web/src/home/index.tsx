import { isDemo } from '@tupa/account/demo';
import { Brand, PageFooter } from '@tupa/account/react';
import type { ReactNode } from 'react';
import { useDays, useLocale, type Language } from '../i18n';
import { SyncNote } from '../parts';
import { useSnapshot } from '../records';
import { useAppName } from '../session';
import { Avatar } from '../settings';
import { today } from '../time';

/**
 * The first screen of an app: the mark of Tupa and the person above, the server it belongs to below.
 * Everything between them stands on the same two edges.
 */
export function HomePage({
  title,
  door = false,
  onSettings,
  children,
}: {
  /** Left out while nothing is there yet, because then the words of the page are the title. */
  title?: string | undefined;
  /** Whether the picture is a doorway, whose light falls on the ground. */
  door?: boolean;
  onSettings: () => void;
  children: ReactNode;
}) {
  const days = useDays();
  const language = useLocale() as Language;
  const { sync } = useSnapshot();
  return (
    <div className="a-home" data-door={door || undefined}>
      <Brand app={useAppName()}>
        <Avatar onClick={onSettings} />
      </Brand>
      <main data-page>
        {title && (
          <header>
            <h1 className="t-title">{title}</h1>
            <p>{days.long(today())}</p>
          </header>
        )}
        {children}
        <SyncNote />
      </main>
      <PageFooter language={language} online={isDemo || sync === 'synced' || sync === 'syncing'} />
    </div>
  );
}
