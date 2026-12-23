import { repository } from '../built';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import type { Guide } from '../repository';
import { Page, SOURCE } from './kit';
import { Onward, Side, type SideGroup } from './side';

export const Guides = () => {
  const { guides: words, nav } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={nav.guides}>
      {repository.guides.map(({ title, guides: list }) => (
        <section key={title} className="part beside">
          <h2 className="t-heading">{title}</h2>
          <ul className="board">
            {list.map(({ slug, title }) => (
              <li key={slug}>
                <a href={`/guides/${slug}`}>
                  <b>{title}</b>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
};

const groups: SideGroup[] = repository.guides.map(({ title, guides }) => ({
  title,
  items: guides.map(({ slug, title }) => ({ title, href: `/guides/${slug}` })),
}));
export const GuidesFrame = ({ path, children }: { path: string; children: ReactNode }) => {
  const { nav, guides: words } = useCopy();
  return (
    <div className="shelf" data-area>
      <Side label={nav.guides} groups={groups} path={path} />
      <div data-view>
        {children}
        {path !== '/guides' && <Onward groups={groups} path={path} label={words.next} />}
      </div>
    </div>
  );
};

/** The part of a guide that is being read: the last one whose title has reached the top. */
const useReading = (parts: Guide['parts']) => {
  const [reading, setReading] = useState<string>();
  useEffect(() => {
    const look = () => {
      const passed = parts.findLast(({ id }) => {
        const title = document.getElementById(id);
        return title && title.getBoundingClientRect().top < 140;
      });
      const isEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      setReading((isEnd && scrollY > 0 ? parts.at(-1) : passed)?.id);
    };
    look();
    addEventListener('scroll', look, { passive: true });
    return () => removeEventListener('scroll', look);
  }, [parts]);
  return reading;
};

/** Copy buttons of the code inside a guide. */
const useCopying = (guide: Guide) => {
  const { code: words } = useCopy();
  const prose = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stop = new AbortController();
    for (const button of prose.current!.querySelectorAll('[data-copy]')) {
      button.textContent = words.copy;
      let timer = 0;
      button.addEventListener(
        'click',
        async () => {
          const code = button.closest('figure')!.querySelector('code')!.textContent;
          await navigator.clipboard.writeText(code);
          button.textContent = words.copied;
          clearTimeout(timer);
          timer = window.setTimeout(() => (button.textContent = words.copy), 1600);
        },
        { signal: stop.signal },
      );
    }
    return () => stop.abort();
  }, [guide, words]);
  return prose;
};

export const GuidePage = ({ guide }: { guide: Guide }) => {
  const { guides: words } = useCopy();
  const reading = useReading(guide.parts);
  const prose = useCopying(guide);
  return (
    <Page title={`*${guide.title}*`} tab={guide.title} over={<a href="/guides">{words.all}</a>}>
      <div className="reading">
        <div>
          {/* Written in this repository and turned into HTML while the site was built. */}
          <div ref={prose} className="prose" dangerouslySetInnerHTML={{ __html: guide.html }} />
          <p className="source">
            <a href={`${SOURCE}/blob/main/${guide.path}`}>{words.source}</a>
          </p>
        </div>
        {guide.parts.length > 1 && (
          <nav aria-label={words.here}>
            <b>{words.here}</b>
            {guide.parts.map(({ id, title }) => (
              <a key={id} href={`#${id}`} aria-current={id === reading ? 'true' : undefined}>
                {title}
              </a>
            ))}
          </nav>
        )}
      </div>
    </Page>
  );
};
