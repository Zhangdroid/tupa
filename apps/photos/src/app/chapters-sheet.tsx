import type { OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSmall } from '@tupa/app-web/photo/small';
import { Sheet } from '@tupa/controls';
import type { Chapter } from '../core/chapters';
import { useTitles } from './wall';

/** Every trip and month with a photo of it, to get to an old one without scrolling for minutes. */
export function ChaptersSheet({
  open,
  onClose,
  chapters,
  onPick,
}: OpenSheet & { chapters: readonly Chapter[]; onPick: (key: string) => void }) {
  const t = useTranslations('wall');
  const years = [...Map.groupBy(chapters, ({ to }) => to.slice(0, 4))];
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('chapters')}>
      <div className="ph-chapters">
        {years.map(([year, own]) => (
          <section key={year} aria-label={year}>
            <h3 className="t-heading t-num">{year}</h3>
            <ul>
              {own.map((chapter) => (
                <li key={chapter.key}>
                  <Line
                    chapter={chapter}
                    onPick={() => {
                      onClose();
                      onPick(chapter.key);
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}

function Line({ chapter, onPick }: { chapter: Chapter; onPick: () => void }) {
  const titles = useTitles();
  const cover = chapter.photos.find(({ favorite }) => favorite) ?? chapter.photos[0]!;
  const small = useSmall(cover);
  return (
    <button type="button" onClick={onPick}>
      <span className="ph-cover">{small && <img src={small.url} alt="" />}</span>
      <span>
        <b>{titles.title(chapter)}</b>
        <small>{titles.facts(chapter).slice(0, 3).join(' · ')}</small>
      </span>
    </button>
  );
}
