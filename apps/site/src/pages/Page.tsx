import { Card, Dock, Stage } from '@tupa/controls';
import { type ReactNode, useEffect } from 'react';
import { homeHref, logoHref, type PageName, pageHref } from '../address';
import { COPY, type Lang, LangContext } from '../content';
import { spoken, useSpoken } from '../language';
import { Footer } from '../sections/Footer';
import { Lines, Words } from '../sections/Lines';
import { Import, IMPORT } from './import';
import type { Text } from './kit';
import { Lost, LOST } from './lost';
import { PRIVACY } from './privacy';
import { SUPPORT } from './support';
import { TERMS } from './terms';

const TEXTS = { support: SUPPORT, privacy: PRIVACY, terms: TERMS };
const PAGES = ['docs', 'support', 'privacy', 'terms'] as const;
const isText = (page: PageName): page is keyof typeof TEXTS => page in TEXTS;

const WORDS = { en: 'On this page', zh: '本页内容' };

const TextPage = ({ of, lang }: { of: Text; lang: Lang }) => (
  <article className="wide text">
    <header>
      <h1 className="t-title">
        <Lines of={of.title} />
      </h1>
      <p className="t-lead">
        <Words of={of.lead} />
      </p>
      {of.since && <p className="t-small">{of.since}</p>}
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
  const { nav, hero, footer } = COPY[lang];
  const labels = { ...footer, docs: nav.docs };
  const tab =
    docs?.tab(lang) ??
    (isText(page) ? TEXTS[page][lang] : (page === 'i' ? IMPORT : LOST)[lang]).tab;
  useEffect(() => {
    document.title = tab;
  }, [tab]);
  // The logo stands in the corner and moves into the navigation, as on the home page.
  useEffect(() => {
    const onScroll = () => document.documentElement.toggleAttribute('data-inside', scrollY > 60);
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  return (
    <LangContext value={lang}>
      <Stage
        dock={
          <>
            <Dock
              pages={PAGES.map((value) => ({ value, label: labels[value] }))}
              value={PAGES.find((name) => name === page)}
              brand={<span className="berth" />}
              onValueChange={(next) => location.assign(pageHref(next))}
              labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
            />
            <a className="logo" href={homeHref()} aria-label="Tupa">
              <img src={logoHref()} alt="" width="40" height="40" />
              <span>Tupa</span>
            </a>
          </>
        }
      >
        {docs ? (
          docs.body(lang)
        ) : isText(page) ? (
          <TextPage of={TEXTS[page][lang]} lang={lang} />
        ) : page === 'i' ? (
          <Import lang={lang} />
        ) : (
          <Lost lang={lang} />
        )}
        <Footer />
      </Stage>
    </LangContext>
  );
};
