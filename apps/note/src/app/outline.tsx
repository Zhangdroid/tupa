import { useTranslations } from '@tupa/app-web/i18n';
import { calm } from '@tupa/controls';
import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useState } from 'react';

/** One heading leads nowhere. */
const least = 2;
/** The bar of the page, and some air. */
const above = 84;

const headingsIn = (editor: Editor) =>
  [...editor.view.dom.children].filter(
    (one) => /^H[1-3]$/.test(one.tagName) && one.textContent.trim(),
  );

/** The headings of a long note, beside it on a wide screen. */
export function Outline({ editor }: { editor: Editor }) {
  const t = useTranslations('note');
  const { headings } = useEditorState({
    editor,
    selector: ({ editor }) => {
      // Without their places, which change with every letter above them.
      const headings: { level: number; words: string }[] = [];
      editor.state.doc.forEach((node) => {
        const words = node.type.name === 'heading' && node.textContent.trim();
        if (words) headings.push({ level: node.attrs.level as number, words });
      });
      return { headings };
    },
  });
  const [current, setCurrent] = useState(0);
  const isLong = headings.length >= least;
  useEffect(() => {
    if (!isLong) return;
    const read = () => {
      if (!matchMedia('(min-width: 1200px)').matches) return;
      const isEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const line = isEnd ? innerHeight : above + 40;
      const all = headingsIn(editor);
      let [low, high] = [0, all.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (all[middle]!.getBoundingClientRect().top < line) low = middle + 1;
        else high = middle;
      }
      setCurrent(Math.max(0, low - 1));
    };
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [editor, headings, isLong]);
  if (!isLong) return null;
  const top = Math.min(...headings.map(({ level }) => level));
  return (
    <nav className="n-outline" data-wide="" aria-label={t('outline')}>
      <h2 className="t-heading">{t('outline')}</h2>
      <ul>
        {headings.map(({ level, words }, at) => (
          <li key={at} style={{ paddingLeft: (level - top) * 14 }}>
            <button
              type="button"
              aria-current={at === current ? 'true' : undefined}
              onClick={() => {
                const heading = headingsIn(editor)[at];
                if (!heading) return;
                const y = heading.getBoundingClientRect().top + scrollY - above;
                scrollTo({ top: y, behavior: calm() ? 'instant' : 'smooth' });
              }}
            >
              {words}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
