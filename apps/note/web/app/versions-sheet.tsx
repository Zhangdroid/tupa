import type { OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useClient } from '@tupa/app-web/world';
import { Button, Sheet } from '@tupa/controls';
import { useEffect, useMemo, useState } from 'react';
import type { Draft } from '../core/actions';
import { parse } from '../core/markdown';
import { readNote, type Note } from '../core/model';
import { versionsOf, type Version } from '../core/versions';
import { historyOf } from './history';
import { Preview } from './tile';
import { useWords } from './words';

const most = 20;

/** What the note said before. Of every pause in the writing a few are shown. */
export function VersionsSheet({
  open,
  onClose,
  note,
  onPick,
}: OpenSheet & { note: Note; onPick: (draft: Draft) => void }) {
  const t = useTranslations('versions');
  const words = useWords();
  const client = useClient();
  const [found, setFound] = useState<Version[] | 'failed'>();
  const { id, zoneId } = note;
  useEffect(() => {
    let current = true;
    const look = async () => {
      if (!client) return;
      const all: Version[] = [];
      for await (const { seq, record } of historyOf(client, zoneId, id)) {
        if (!current) return;
        const { title, named, content } = readNote(record);
        const time = Number(record.updatedAt.slice(0, 13));
        all.push({ id: seq, time, title: named ? title : '', content });
        // The first ones are there at once, while older ones are still on their way.
        if (all.length % 25 === 0) {
          const some = versionsOf(all);
          if (some.length > 1) setFound(some);
          if (some.length > most) return;
        }
      }
      if (current) setFound(versionsOf(all));
    };
    look().catch(() => current && setFound((known) => known ?? 'failed'));
    return () => {
      current = false;
    };
  }, [client, id, zoneId]);
  // The first one is what stands on the page.
  const earlier = useMemo(() => (Array.isArray(found) ? found.slice(1) : []), [found]);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <div className="n-versions" aria-busy={!found}>
        {earlier.map(({ id, time, title, content }) => (
          <section key={id}>
            <header>
              <h3 className="t-heading">{words.moment(time)}</h3>
              <Button
                onClick={() => {
                  onPick({ title, content });
                  onClose();
                }}
              >
                {t('take')}
              </Button>
            </header>
            <div className="n-words">
              {title && <b>{title}</b>}
              <Preview doc={parse(content)} />
            </div>
          </section>
        ))}
        {found && !earlier.length && (
          <p className="n-none">{t(found === 'failed' ? 'failed' : 'none')}</p>
        )}
      </div>
    </Sheet>
  );
}
