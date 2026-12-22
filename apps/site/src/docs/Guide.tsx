import { AsyncButton, Card, Ground, Icon, type IconName } from '@tupa/controls';
import { type MouseEvent, useRef } from 'react';
import {
  CONNECTOR,
  docHref,
  homeHref,
  pageHref,
  type PageName,
  SOURCE,
  SOURCE_IS_OPEN,
} from '../address';
import { COPY, type Lang } from '../content';
import { Lines, Words } from '../sections/Lines';
import { ChatGPT, Claude } from '../sections/Logos';
import { Drawing } from './drawings';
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
    soon: 'The source of Tupa isn’t public yet. Everything here that needs it works from the day it opens.',
  },
  zh: {
    all: '全部页面',
    start: '总览',
    next: '下一页',
    address: '填给助手的地址',
    soon: 'Tupa 的代码还没有公开。这里需要用到代码的步骤和指南，开放那天起就能用。',
  },
};

/** Other companies show their own logo next to the steps for their product. */
const LOGOS: Record<string, typeof Claude> = { claude: Claude, chatgpt: ChatGPT };

const ICONS: Record<Exclude<DocName, 'index'>, IconName> = {
  install: 'computer',
  'first-steps': 'key',
  trip: 'suitcase',
  data: 'arch',
  sharing: 'letter',
  ai: 'assistant',
  assistant: 'talk',
  'trip-connector': 'share',
  backup: 'nas',
  problems: 'clock',
  build: 'idea',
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
    .replace(/<a href="repo:([^"]+)">([\s\S]*?)<\/a>/g, (_, path, words) =>
      SOURCE_IS_OPEN ? `<a href="${SOURCE}/blob/main/${path}">${words}</a>` : `<b>${words}</b>`,
    )
    .replace(
      /href="(docs|page|home):([^"]+)"/g,
      (_, kind: string, to: string) => `href="${target(kind, to)}"`,
    );
const needsSource = ({ parts }: Doc) =>
  parts.some(({ body }) =>
    body.some((piece) =>
      'html' in piece
        ? piece.html.includes('"repo:')
        : 'code' in piece && piece.code.includes('git clone'),
    ),
  );

/** Something to paste somewhere else. A word such as --plan is broken only if it is very long. */
const Copyable = ({ of, label, lang }: { of: string; label?: string; lang: Lang }) => {
  const { copy, copied } = COPY[lang].start;
  const code = useRef<HTMLElement>(null);
  return (
    <div className="copyable" data-lines={of.includes('\n') || undefined}>
      <div>
        {label && <p className="t-small">{label}</p>}
        <pre tabIndex={0}>
          <code ref={code}>
            {of
              .split(/(\s+)/)
              .map((word, i) => (/^\S{1,31}$/.test(word) ? <span key={i}>{word}</span> : word))}
          </code>
        </pre>
      </div>
      <AsyncButton
        busy={copy}
        done={copied}
        action={() => navigator.clipboard.writeText(of)}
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
    <List className="steps">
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

/** Every page, one line each. The start page of the docs shows it whole. */
const Board = ({ lang }: { lang: Lang }) => (
  <nav className="board" aria-label={WORDS[lang].all}>
    {GROUPS.map(({ title, pages }) => (
      <section key={title.en}>
        <h2 className="t-heading">{title[lang]}</h2>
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
        </ul>
      </section>
    ))}
  </nav>
);

/** The list of pages beside a page, with the parts of the one that is open. */
const List = ({ lang, open }: { lang: Lang; open: DocName }) => (
  <>
    <a href={docHref('index')}>{WORDS[lang].start}</a>
    {GROUPS.map(({ title, pages }) => (
      <section key={title.en}>
        <h2 className="t-small">{title[lang]}</h2>
        {pages.map((name) => {
          const { name: full, short, parts } = docOf(lang, name);
          return name === open ? (
            <div key={name} className="here">
              <a href={docHref(name)} aria-current="page">
                {short ?? full}
              </a>
              {parts.map((part) => (
                <a key={part.id} href={`#${part.id}`}>
                  {part.title}
                </a>
              ))}
            </div>
          ) : (
            <a key={name} href={docHref(name)}>
              {short ?? full}
            </a>
          );
        })}
      </section>
    ))}
  </>
);

/** On a phone the list folds away. It closes once a part of this page is chosen. */
const Folded = ({ lang, open }: { lang: Lang; open: DocName }) => {
  const box = useRef<HTMLDetailsElement>(null);
  const close = ({ target }: MouseEvent) => {
    if (target instanceof HTMLAnchorElement && target.hash) box.current!.open = false;
  };
  return (
    <details className="folded" ref={box}>
      <summary>
        {WORDS[lang].all}
        <Icon name="arrow-up" />
      </summary>
      <nav className="pages" aria-label={WORDS[lang].all} onClick={close}>
        <List lang={lang} open={open} />
      </nav>
    </details>
  );
};

export const Guide = ({ name, lang }: { name: DocName; lang: Lang }) => {
  const doc = docOf(lang, name);
  const words = WORDS[lang];
  const following = DOC_NAMES[DOC_NAMES.indexOf(name) + 1];
  const start = name === 'index';
  return (
    <article className="wide text guide" data-start={start || undefined} data-thing={doc.thing}>
      <header>
        <h1 className="t-title">
          <Lines of={doc.title} />
        </h1>
        <p className="t-lead">
          <Words of={doc.lead} />
        </p>
      </header>
      {start && <Drawing name="front" alt="" lang={lang} />}
      {start ? (
        <Board lang={lang} />
      ) : (
        <>
          <nav className="contents pages" aria-label={words.all}>
            <List lang={lang} open={name} />
          </nav>
          <Folded lang={lang} open={name} />
        </>
      )}
      <div className="parts">
        {!SOURCE_IS_OPEN && needsSource(doc) && (
          <Card>
            <p>{words.soon}</p>
          </Card>
        )}
        {name === 'trip-connector' && <Copyable of={CONNECTOR} label={words.address} lang={lang} />}
        {doc.parts.map((part) => (
          <Part key={part.id} of={part} lang={lang} />
        ))}
        {following && !start && <Ground light="22%" />}
        {following && !start && (
          <a className="next" href={docHref(following)}>
            <span className="t-small">{words.next}</span>
            <b>{docOf(lang, following).name}</b>
            <span>{docOf(lang, following).about}</span>
          </a>
        )}
      </div>
    </article>
  );
};
