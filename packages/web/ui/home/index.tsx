import { Brand, PageFooter } from '@tupa/account/react';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { OpenSheet } from '../forms';
import { useDays, useLocale, useTranslations, type Language } from '../../core/i18n';
import { SyncNote } from '../components';
import { useSettling } from '../moment';
import { useAppName } from '../session';
import { Avatar, useOpenSettings } from '../settings';
import { today } from '../../core/time';

/**
 * The first screen of an app: its icon and name, the day and the person above, the ground it stands on below.
 * Everything between them stands on the same two edges. The server is named in the settings only.
 */
export function HomePage({
  title,
  door = false,
  settings,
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
  /** The standard panel unless the app has extra settings or its own form stack. */
  settings?: ComponentType<OpenSheet>;
  onSettings?: () => void;
  children: ReactNode;
}) {
  const days = useDays();
  const openSettings = useOpenSettings(settings);
  const language = useLocale() as Language;
  const page = useRef<HTMLDivElement>(null);
  // The first thing someone adds, or a line about the connection, changes how tall the page is.
  useSettling(page, '.a-home > footer');
  return (
    <div className="a-home" ref={page} data-door={door || undefined}>
      <Brand app={useAppName()} note={days.long(today())}>
        <Avatar onClick={onSettings ?? openSettings} />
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

/** Delay the message for a quick first sync. No empty state until a first answer arrives. */
export function WaitingForRecords({ message }: { message?: string }) {
  const t = useTranslations('sync');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 800);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status">
      {slow ? <p className="a-sync-note">{message ?? t('syncing')}</p> : <div aria-busy="true" />}
    </div>
  );
}
