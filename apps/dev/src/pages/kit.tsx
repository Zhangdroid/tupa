import { Ground, Headline, Words } from '@tupa/controls';
import { type ReactNode, useEffect } from 'react';
import { COPY, useCopy, useLang } from '../content';
import type { Summary } from '../report';
import { hasFailed } from '../report';

export const SOURCE = 'https://github.com/Zhangdroid/tupa';

const PARTS = ['quality', 'features', 'screens', 'coverage', 'runs'] as const;
/** The pages about tests belong together. */
const Parts = ({ open }: { open: (typeof PARTS)[number] }) => {
  const { quality } = useCopy();
  return (
    <nav className="parts" aria-label={quality.parts}>
      {PARTS.map((part) => (
        <a key={part} href={`/${part}`} aria-current={part === open ? 'page' : undefined}>
          {part === 'quality' ? quality.name : quality[part]}
        </a>
      ))}
    </nav>
  );
};

/** The frame of every page. */
export const Page = ({
  title,
  lead,
  lit = false,
  tab,
  part,
  over,
  children,
}: {
  title: string | string[];
  lead?: string;
  lit?: boolean;
  /** The name of the browser tab, if it is not that of the site. */
  tab?: string;
  /** Which of the pages about tests this is. */
  part?: (typeof PARTS)[number];
  /** A line above the title that leads back. */
  over?: ReactNode;
  children?: ReactNode;
}) => {
  const lang = useLang();
  useEffect(() => {
    document.title = tab ? `${tab} · Tupa` : COPY[lang].name;
  }, [tab, lang]);
  return (
    <article className="wide page" data-page>
      <header>
        {part && <Parts open={part} />}
        {over && <p className="over">{over}</p>}
        <Headline as="h1" of={title} lit={lit} />
        {lead && (
          <p className="t-lead">
            <Words of={lead} />
          </p>
        )}
      </header>
      {children}
    </article>
  );
};

/** Takes the place of what is not there yet or cannot be. */
export const Waiting = ({ of, none }: { of: unknown; none?: string }) => {
  const { loading, offline } = useCopy();
  return (
    <p className="waiting" role="status">
      {of === undefined ? loading : of === null ? offline : none}
    </p>
  );
};

/** Passed, failed or not run, in a shape and in words, so that it needs no color. */
export const Mark = ({ is }: { is: 'passed' | 'failed' | 'skipped' }) => {
  const { runs, run } = useCopy();
  const words = { passed: runs.passed, failed: runs.failed, skipped: run.skipped };
  return (
    <svg className="mark" data-is={is} viewBox="0 0 24 24" role="img" aria-label={words[is]}>
      <circle cx="12" cy="12" r="11" />
      <path
        d={{ passed: 'M7 12.4l3.4 3.4L17 9', failed: 'M8 8l8 8M16 8l-8 8', skipped: 'M8 12h8' }[is]}
      />
    </svg>
  );
};
export const markOf = (run: Summary) => (hasFailed(run) ? 'failed' : 'passed');

export const Footer = () => {
  const { foot } = useCopy();
  return (
    <footer className="wide">
      <p>{foot.line}</p>
      <nav>
        <a href="/changes">{foot.changes}</a>
        <a href="/openapi.json">{foot.openapi}</a>
        <a href="/llms.txt">{foot.llms}</a>
        <a href={SOURCE}>{foot.source}</a>
        <a href="https://tupa.one">{foot.site}</a>
        <a href="https://demo.tupa.one">{foot.demo}</a>
      </nav>
      <Ground light="50%" stones />
    </footer>
  );
};
