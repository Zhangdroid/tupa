import { Brand, PageFooter } from '@tupa/account/react';
import type { ReactNode } from 'react';
import { useDays, useLocale, type Language } from '../i18n';
import { SyncNote } from '../parts';
import { useAppName } from '../session';
import { Avatar } from '../settings';
import { today } from '../time';

/**
 * The first screen of an app: its icon and name, the day and the person above, the ground it stands on below.
 * Everything between them stands on the same two edges. The server is named in the settings only.
 */
export function HomePage({
  title,
  door = false,
  onSettings,
  children,
}: {
  /**
   * Only read aloud, because the mark above already names the app. Left out while nothing is there
   * yet, because then the words of the page are the title.
   */
  title?: string | undefined;
  /** Whether the picture is a doorway, whose light falls on the ground. */
  door?: boolean;
  onSettings: () => void;
  children: ReactNode;
}) {
  const days = useDays();
  const language = useLocale() as Language;
  return (
    <div className="a-home" data-door={door || undefined}>
      <Brand app={useAppName()} note={days.long(today())}>
        <Avatar onClick={onSettings} />
      </Brand>
      <div className="a-main" data-page>
        {/* Glass shows the text below it, and nobody should see this one there. */}
        {title && (
          <h1 className="a-unseen" data-notext="">
            {title}
          </h1>
        )}
        {children}
        <SyncNote />
      </div>
      <PageFooter language={language} />
    </div>
  );
}
