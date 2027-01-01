import { enterPart, Headline, Segmented, Words } from '@tupa/controls';
import { Foot } from '@tupa/controls/site';
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { CHECKS, COPY, lasted, useCopy, useLang } from '../content';
import { fileOf } from '../data';
import { choosePlatform, usePlatform } from '../platform';
import { type Check, hasFailed, PLATFORMS, type Screen, type Summary } from '../report';

export const SOURCE = 'https://github.com/Zhangdroid/tupa';

const PARTS = ['quality', 'features', 'screens', 'coverage', 'runs'] as const;
/** The pages about tests belong together. */
export const Parts = ({ path }: { path: string }) => {
  const { quality } = useCopy();
  return (
    <nav className="wide parts" aria-label={quality.parts}>
      {PARTS.map((part) => (
        <a
          key={part}
          href={`/${part}`}
          aria-current={part === path.split('/')[1] ? 'page' : undefined}
        >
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
  over,
  children,
}: {
  title: string | string[];
  lead?: string;
  lit?: boolean;
  /** The name of the browser tab, if it is not that of the site. */
  tab?: string;
  /** A line above the title that leads back. */
  over?: ReactNode;
  children?: ReactNode;
}) => {
  const lang = useLang();
  useEffect(() => {
    document.title = tab ? `${tab} · Tupa` : COPY[lang].name;
  }, [tab, lang]);
  return (
    <article className="wide page">
      <header>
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

/** Goes from the pages in a browser to the iPhone and Android. The choice stays on the next page. */
export const Platforms = () => {
  const { platforms } = useCopy();
  const platform = usePlatform();
  return (
    <Segmented
      aria-label={platforms.name}
      items={PLATFORMS.map((value) => ({ value, label: value }))}
      value={platform}
      onValueChange={choosePlatform}
    />
  );
};

/** Every check under what it is about. A platform without one is not left out. */
export const Checks = ({ checks, whole }: { checks: Check[]; whole?: boolean }) => {
  const lang = useLang();
  const { platforms, run } = useCopy();
  return (['shared', ...PLATFORMS] as const).map((group) => {
    const own = checks.filter(({ name }) => (CHECKS[name]?.on ?? 'shared') === group);
    if (!own.length && (!whole || group === 'shared')) return null;
    return (
      <section key={group} className="group">
        <h3>{group === 'shared' ? platforms.shared : group}</h3>
        {own.length ? (
          <ul className="board checks">
            {own.map(({ name, result, seconds, reason, kept }) => (
              <li key={name}>
                <Mark is={result} />
                <b>{name}</b>
                <span>{reason ?? CHECKS[name]?.[lang]}</span>
                <small>
                  {kept ? (
                    <a href={`/runs/${kept.run}`}>{run.kept(kept.commit.slice(0, 7))}</a>
                  ) : seconds === undefined ? (
                    run.skipped
                  ) : (
                    lasted(lang, seconds)
                  )}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="none">{platforms.noChecks}</p>
        )}
      </section>
    );
  });
};

/** Content that is exchanged where it stands. The new one fades in as soon as `of` differs. */
export const Swap = ({ of, children }: { of: string; children: ReactNode }) => {
  const part = useRef<HTMLDivElement>(null);
  const shown = useRef(of);
  useLayoutEffect(() => {
    if (shown.current === of) return;
    shown.current = of;
    enterPart([part.current!]);
  }, [of]);
  return (
    <div ref={part} className="swap">
      {children}
    </div>
  );
};

/** The end of every page, with everything that this site holds. */
export const Footer = () => {
  const { api, foot, nav, types, tools, quality, start } = useCopy();
  const link = (label: string, href: string) => ({ label, href });
  return (
    <Foot
      line={foot.line.map((line, i) => (
        <Fragment key={line}>
          {i > 0 && <br />}
          <Words of={line} />
        </Fragment>
      ))}
      groups={[
        {
          title: foot.build,
          links: [
            link(nav.start, '/start'),
            link(start.paths.app[0]!, '/guides/build/new-app'),
            link(nav.guides, '/guides'),
            link(foot.changes, '/changes'),
          ],
        },
        {
          title: nav.api,
          links: [
            link(api.all, '/api'),
            link(tools.name, '/tools'),
            link(types.name, '/types'),
            link(foot.openapi, '/openapi.json'),
            link(foot.llms, '/llms.txt'),
          ],
        },
        {
          title: quality.parts,
          links: PARTS.map((part) =>
            link(part === 'quality' ? quality.name : quality[part], `/${part}`),
          ),
        },
        {
          title: foot.more,
          links: [
            link('GitHub', SOURCE),
            link(foot.site, 'https://tupa.one'),
            link(foot.demo, 'https://demo.tupa.one'),
          ],
        },
      ]}
      note={foot.note}
      top={foot.top}
    />
  );
};

/** Pictures of screens of one size, in a frame like that of a phone if they are from one. */
export const Gallery = ({ screens, run }: { screens: Screen[]; run: string }) => {
  const isPhone = screens[0]?.size === 'phone';
  return (
    <ul className="gallery" data-size={isPhone ? 'phone' : 'laptop'}>
      {screens.map(({ name, picture, run: from = run }) => (
        <li key={from + picture}>
          <a href={fileOf(from, picture)} target="_blank" rel="noreferrer">
            <img
              src={fileOf(from, picture)}
              alt=""
              loading="lazy"
              width={isPhone ? 390 : 1440}
              height={isPhone ? 844 : 789}
            />
            <span>{name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
};
