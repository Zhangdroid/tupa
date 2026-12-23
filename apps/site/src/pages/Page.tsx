import { Card, Stage } from '@tupa/controls';
import { useInside } from '@tupa/controls/site';
import { type ReactNode, useEffect } from 'react';
import type { PageName } from '../address';
import { type Lang, LangContext } from '../content';
import { spoken, useSpoken } from '../language';
import { Footer } from '../sections/Footer';
import { Lines, Words } from '../sections/Lines';
import { Model } from '../sections/Model';
import { Nav, PLACES } from '../sections/Nav';
import { Apps, APPS } from './apps';
import { Import, IMPORT } from './import';
import { Install, INSTALL } from './install';
import type { Text } from './kit';
import { Lost, LOST } from './lost';
import { PRIVACY } from './privacy';
import { SUPPORT } from './support';
import { TERMS } from './terms';

const TEXTS = { support: SUPPORT, privacy: PRIVACY, terms: TERMS };
const isText = (page: PageName): page is keyof typeof TEXTS => page in TEXTS;

/** The pages with a component of their own. */
const PAGES = {
  apps: [Apps, APPS],
  install: [Install, INSTALL],
  i: [Import, IMPORT],
  '404': [Lost, LOST],
} as const;

const WORDS = { en: 'On this page', zh: '本页内容' };

/** Nothing in the house stands for the terms. */
const THINGS = { support: 'letter', privacy: 'cabinet', terms: undefined } as const;

const TextPage = ({ page, lang }: { page: keyof typeof TEXTS; lang: Lang }) => {
  const of: Text = TEXTS[page][lang];
  const thing = THINGS[page];
  return (
    <article className="wide text">
      <header>
        <h1 className="t-title">
          <Lines of={of.title} />
        </h1>
        <p className="t-lead">
          <Words of={of.lead} />
        </p>
        {of.since && <p className="t-small">{of.since}</p>}
        {thing && <Model name={thing} />}
      </header>
      <nav className="contents" aria-label={WORDS[lang]}>
        <p className="t-small">{WORDS[lang]}</p>
        {of.parts.map(({ id, title }) => (
          <a key={id} href={`#${id}`}>
            {title}
          </a>
        ))}
      </nav>
      <div className="parts">
        {of.brief && (
          <Card>
            <h2>{of.brief.title}</h2>
            <ul>
              {of.brief.points.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
          </Card>
        )}
        {of.parts.map(({ id, title, body }) => (
          <section key={id} id={id}>
            <h2 className="t-heading">{title}</h2>
            {body}
          </section>
        ))}
      </div>
    </article>
  );
};

/** The docs are many words, so only their own pages bring them along. */
export interface Docs {
  tab: (lang: Lang) => string;
  body: (lang: Lang) => ReactNode;
}

/** Every page of tupa.one except the home page. `first` is the language of the first picture. */
export const Page = ({
  page,
  docs,
  first = spoken,
}: {
  page: PageName;
  docs?: Docs | undefined;
  first?: () => Lang;
}) => {
  const lang = useSpoken(first);
  const [Own, own] = page in PAGES ? PAGES[page as keyof typeof PAGES] : [];
  const tab = docs?.tab(lang) ?? (isText(page) ? TEXTS[page] : own!)[lang].tab;
  useEffect(() => {
    document.title = tab;
  }, [tab]);
  // On the home page the picture of the first screen decides.
  useInside();
  return (
    <LangContext value={lang}>
      <Stage dock={<Nav value={PLACES.find((place) => place === page)} />}>
        {docs ? (
          docs.body(lang)
        ) : isText(page) ? (
          <TextPage page={page} lang={lang} />
        ) : (
          Own && <Own lang={lang} />
        )}
        <Footer />
      </Stage>
    </LangContext>
  );
};
