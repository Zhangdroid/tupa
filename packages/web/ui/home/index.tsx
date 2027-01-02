import { Brand, PageFooter } from '@tupa/account/react';
import { useRef, type ComponentType, type ReactNode } from 'react';
import type { OpenSheet } from '../forms';
import { useDays, useLocale, useTranslations, type Language } from '../../core/i18n';
import { SyncNote } from '../components/sync';
import { Loading } from '../components/feedback';
import { useSnapshot } from '../../core/records';
import { syncDisplay } from '../../core/records/display';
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
  hasContent,
  loading,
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
  /** Locally available items always win over the state of the connection. */
  hasContent: boolean;
  loading?: string;
  /** The standard panel unless the app has extra settings or its own form stack. */
  settings?: ComponentType<OpenSheet>;
  onSettings?: () => void;
  children: ReactNode;
}) {
  const days = useDays();
  const t = useTranslations('sync');
  const snapshot = useSnapshot();
  const display = syncDisplay(snapshot);
  const show = hasContent || display.allowsEmpty;
  const openSettings = useOpenSettings(settings);
  const language = useLocale() as Language;
  const page = useRef<HTMLDivElement>(null);
  // The first thing someone adds, or a line about the connection, changes how tall the page is.
  useSettling(page, '.a-home > footer');
  return (
    <div className="a-home" ref={page} data-door={(show && door) || undefined}>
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
        {show
          ? children
          : display.waiting && (
              <Loading message={loading ?? t('syncing')} progress={snapshot.arriving} />
            )}
        <SyncNote />
      </div>
      <PageFooter language={language} />
    </div>
  );
}
