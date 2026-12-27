import {
  AsyncButton,
  changePage,
  Ground,
  Icon,
  type IconName,
  Niche,
  PathFold,
  PathNav,
} from '@tupa/controls';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CONNECTOR, DEV, docHref, homeHref, pageHref, type PageName, SOURCE } from '../address';
import { COPY, type Lang } from '../content';
import { count } from '../count';
import { Lines, Words } from '../sections/Lines';
import { ChatGPT, Claude } from '../sections/Logos';
import { Model, type ThingName } from '../sections/Model';
import { Drawing } from './drawings';
import { House } from './House';
import type { Doc, DocPart, DocPiece } from './markdown';
import { DOC_NAMES, type DocName, GROUPS } from './names';
import { docOf } from './pages';
import { Shot } from './Shot';

const WORDS = {
  en: {
    all: 'All pages',
    start: 'Overview',
    next: 'Next',
    address: 'Address for your assistant',
    dev: 'Developer site',
    devAbout: 'dev.tupa.one, with the API to try',
  },
  zh: {
    all: '全部页面',
    start: '总览',
    next: '下一页',
    address: '填给助手的地址',
    dev: '开发者网站',
    devAbout: 'dev.tupa.one，接口可以直接试',
  },
};

/** Other companies show their own logo next to the steps for their product. */
const LOGOS: Record<string, typeof Claude> = { claude: Claude, chatgpt: ChatGPT };

const ICONS: Record<Exclude<DocName, 'index'>, IconName> = {
  what: 'idea',
  install: 'computer',
  'first-steps': 'key',
  cost: 'receipt',
  trip: 'suitcase',
  data: 'photo',
  sharing: 'letter',
  ai: 'assistant',
  assistant: 'talk',
  'trip-connector': 'share',
  backup: 'nas',
  problems: 'clock',
  build: 'arch',
  developers: 'server',
};

const target = (kind: string, to: string) => {
  const [name = '', part] = to.split('#');
  const hash = part ? `#${part}` : '';
  if (kind === 'docs') return docHref(name as DocName) + hash;
  if (kind === 'page') return pageHref(name as PageName) + hash;
  return homeHref(to);
};
/** Links name what they lead to, such as docs:trip or repo:docs/README.md, and get their address here. */
const linked = (html: string) =>
  html
    .replaceAll('href="repo:', `href="${SOURCE}/blob/main/`)
    .replace(
      /href="(docs|page|home):([^"]+)"/g,
      (_, kind: string, to: string) => `href="${target(kind, to)}"`,
    );

/** Something to paste somewhere else. Each line and word is an element, so that a phone can wrap between them. */
const Copyable = ({ of, label, lang }: { of: string; label?: string; lang: Lang }) => {
  const { copy, copied } = COPY[lang].start;
  const code = useRef<HTMLElement>(null);
  return (
    <div className="copyable" data-lines={of.includes('\n') || undefined}>
      <div>
        {label && <p className="t-small">{label}</p>}
        <pre tabIndex={0}>
          <code ref={code}>
            {of.split('\n').map((line, i) => (
              <span className="line" key={i}>
                {line
                  .split(/(\s+)/)
                  .map((word, at) => (word.trim() ? <span key={at}>{word}</span> : word))}
              </span>
            ))}
          </code>
        </pre>
      </div>
      <AsyncButton
        busy={copy}
        done={copied}
        action={() => {
          count('copy-step');
          return navigator.clipboard.writeText(of);
        }}
        onError={() => getSelection()?.selectAllChildren(code.current!)}
      >
        {copy}
      </AsyncButton>
    </div>
  );
};

const Html = ({ of }: { of: string }) => (
  <div className="prose" dangerouslySetInnerHTML={{ __html: linked(of) }} />
);

const Piece = ({ of, lang }: { of: DocPiece; lang: Lang }) => {
  if ('code' in of) return <Copyable of={of.code} lang={lang} />;
  if ('shot' in of) return <Shot {...of.shot} lang={lang} />;
  if ('draw' in of) return <Drawing {...of.draw} lang={lang} />;
  if ('html' in of) return <Html of={of.html} />;
  const List = of.ordered ? 'ol' : 'ul';
  return (
    <List className="shown">
      {of.steps.map(({ html, ...picture }) => (
        <li key={picture.name}>
          <Shot {...picture} lang={lang} />
          <Html of={html} />
        </li>
      ))}
    </List>
  );
};

const Part = ({ of: { id, title, beside, body }, lang }: { of: DocPart; lang: Lang }) => {
  const Logo = LOGOS[id];
  const words = (
    <>
      <h2 className="t-heading">
        {Logo && <Logo />}
        {title}
      </h2>
      {body.map((piece, i) => (
        <Piece key={i} of={piece} lang={lang} />
      ))}
    </>
  );
  return (
    <section id={id} data-beside={beside ? '' : undefined}>
      {beside ? (
        <>
          <div>{words}</div>
          <Shot {...beside} lang={lang} />
        </>
      ) : (
        words
      )}
    </section>
  );
};

/** What stands beside each group on the start page. */
const MODELS_OF = {
  start: 'computer',
  everyday: 'suitcase',
  ai: 'padlock',
  care: 'nas',
  build: 'rack',
} as const satisfies Record<(typeof GROUPS)[number]['id'], ThingName>;

/** Every page, one line each. The start page of the docs shows it whole. */
const Board = ({ lang }: { lang: Lang }) => (
  <nav className="board" aria-label={WORDS[lang].all}>
    {GROUPS.map(({ id, title, pages }) => (
      <section key={id}>
        <h2 className="t-heading">
          <Model name={MODELS_OF[id]} />
          {title[lang]}
        </h2>
        <ul>
          {pages.map((name) => {
            const doc = docOf(lang, name);
            return (
              <li key={name}>
                <a href={docHref(name)}>
                  <Icon name={ICONS[name]} />
                  <b>{doc.name}</b>
                  <span>{doc.about}</span>
                </a>
              </li>
            );
          })}
          {id === 'build' && (
            <li>
              <a href={DEV}>
                <Icon name="books" />
                <b>{WORDS[lang].dev}</b>
                <span>{WORDS[lang].devAbout}</span>
              </a>
            </li>
          )}
        </ul>
      </section>
    ))}
  </nav>
);

/** All pages for the list beside them, each with its parts. */
const pathOf = (lang: Lang) =>
  GROUPS.map(({ id, title, icon, pages }) => ({
    id,
    icon,
    label: title[lang],
    pages: pages.map((page) => {
      const { name, parts } = docOf(lang, page);
      return {
        href: docHref(page),
        label: name,
        parts: parts.map(({ id, title }) => ({ id, label: title })),
      };
    }),
  }));

/** The page of the docs at an address, if it is one that has the list beside it. */
const docAt = (href: string) => {
  const { origin, pathname } = new URL(href, location.href);
  const name = /\/docs\/([a-z-]+)(?:\.html)?$/.exec(pathname)?.[1];
  const found = DOC_NAMES.find((known) => known === name && known !== 'index');
  return origin === location.origin ? found : undefined;
};

/**
 * From one page of the docs to another only the words change. The list stays the same one, so it can
 * unfold where someone is going, and its light walks there.
 */
const useWay = (first: DocName) => {
  const [name, setName] = useState(first);
  const now = useRef(first);
  useEffect(() => {
    if (first === 'index') return;
    const show = (next: DocName, then: () => void) => {
      now.current = next;
      changePage(() => {
        flushSync(() => setName(next));
        then();
      });
    };
    const top = (y: number) => scrollTo({ top: y, behavior: 'instant' });
    const toPart = () => {
      const part = document.getElementById(location.hash.slice(1));
      if (part) part.scrollIntoView({ behavior: 'instant' });
      else top(0);
    };
    const onClick = (event: globalThis.MouseEvent) => {
      const link = (event.target as Element).closest?.('a');
      if (!link || link.target || event.defaultPrevented || event.button) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const next = docAt(link.href);
      if (!next || next === now.current) return;
      event.preventDefault();
      history.replaceState({ y: scrollY }, '');
      history.pushState(null, '', link.href);
      history.scrollRestoration = 'manual';
      show(next, toPart);
    };
    const onBack = ({ state }: PopStateEvent) => {
      const next = docAt(location.href);
      if (!next || next === now.current) return;
      const y = (state as { y?: number } | null)?.y;
      show(next, () => (y === undefined ? toPart() : top(y)));
    };
    // A reload stays where it was. The browser no longer does that here.
    const { y } = (history.state ?? {}) as { y?: number };
    if (history.scrollRestoration === 'manual' && y !== undefined) top(y);
    const onLeave = () => {
      if (history.scrollRestoration === 'manual') history.replaceState({ y: scrollY }, '');
    };
    document.addEventListener('click', onClick);
    addEventListener('popstate', onBack);
    addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('click', onClick);
      removeEventListener('popstate', onBack);
      removeEventListener('pagehide', onLeave);
    };
  }, [first]);
  return name;
};

export const Guide = ({ name: first, lang }: { name: DocName; lang: Lang }) => {
  const name = useWay(first);
  const doc = docOf(lang, name);
  const words = WORDS[lang];
  const following = DOC_NAMES[DOC_NAMES.indexOf(name) + 1];
  const start = name === 'index';
  useEffect(() => {
    if (!start) document.title = `${docOf(lang, name).name} · Tupa`;
  }, [lang, name, start]);
  const list = (
    <PathNav
      label={words.all}
      start={{ href: docHref('index'), label: words.start }}
      groups={useMemo(() => pathOf(lang), [lang])}
      at={docHref(name)}
    />
  );
  return (
    <article className="wide text guide" data-start={start || undefined}>
      <header>
        <h1 className="t-title">
          <Lines of={doc.title} />
        </h1>
        <p className="t-lead">
          <Words of={doc.lead} />
        </p>
        {doc.thing && <Model name={doc.thing} />}
      </header>
      {start && <House lang={lang} />}
      {start ? (
        <>
          {/* Whoever does not know what this is yet needs that before a list of pages. */}
          <div className="parts">
            <Part of={doc.parts[0]!} lang={lang} />
          </div>
          <Board lang={lang} />
        </>
      ) : (
        <>
          <div className="contents">{list}</div>
          <PathFold label={words.all}>{list}</PathFold>
        </>
      )}
      <div className="parts">
        {name === 'trip-connector' && <Copyable of={CONNECTOR} label={words.address} lang={lang} />}
        {doc.parts.slice(start ? 1 : 0).map((part) => (
          <Part key={part.id} of={part} lang={lang} />
        ))}
        {following && !start && (
          <div className="onward">
            <a className="next" href={docHref(following)}>
              <Niche icon={ICONS[following as keyof typeof ICONS]} lit />
              <span className="t-small">{words.next}</span>
              <b>{docOf(lang, following).name}</b>
              <span>{docOf(lang, following).about}</span>
            </a>
            <Ground light="38px" />
          </div>
        )}
      </div>
    </article>
  );
};
