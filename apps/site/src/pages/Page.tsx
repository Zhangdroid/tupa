import { AsyncButton, Card, Dock, Stage } from '@tupa/controls';
import { useEffect } from 'react';
import { CONNECTOR, homeHref, LOGO, type PageName, pageHref } from '../address';
import { COPY, type Lang, LangContext } from '../content';
import { spoken, useSpoken } from '../language';
import { Footer } from '../sections/Footer';
import { Lines, Words } from '../sections/Lines';
import { DOCS, LOGOS } from './docs';
import { Import, IMPORT } from './import';
import type { Text } from './kit';
import { Lost, LOST } from './lost';
import { PRIVACY } from './privacy';
import { SUPPORT } from './support';
import { TERMS } from './terms';

const TEXTS = { docs: DOCS, support: SUPPORT, privacy: PRIVACY, terms: TERMS };
const PAGES = ['docs', 'support', 'privacy', 'terms'] as const;
const isText = (page: PageName): page is (typeof PAGES)[number] => page in TEXTS;

const WORDS = {
  en: { onPage: 'On this page', docs: 'Guide', address: 'Address for your assistant' },
  zh: { onPage: '本页内容', docs: '指南', address: '填给助手的地址' },
};

/** The address of the connector, to paste into an assistant. */
const Address = ({ lang }: { lang: Lang }) => {
  const { copy, copied } = COPY[lang].start;
  return (
    <Card className="address">
      <div>
        <p className="t-small">{WORDS[lang].address}</p>
        <code>{CONNECTOR}</code>
      </div>
      <AsyncButton
        variant="primary"
        busy={copy}
        done={copied}
        action={() => navigator.clipboard.writeText(CONNECTOR)}
      >
        {copy}
      </AsyncButton>
    </Card>
  );
};

const TextPage = ({ of, page, lang }: { of: Text; page: PageName; lang: Lang }) => (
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
    <nav className="contents" aria-label={WORDS[lang].onPage}>
      <p className="t-small">{WORDS[lang].onPage}</p>
      {of.parts.map(({ id, title }) => (
        <a key={id} href={`#${id}`}>
          {title}
        </a>
      ))}
    </nav>
    <div className="parts">
      {page === 'docs' && <Address lang={lang} />}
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
      {of.parts.map(({ id, title, body }) => {
        const Logo = page === 'docs' ? LOGOS[id] : undefined;
        return (
          <section key={id} id={id}>
            <h2 className="t-heading">
              {Logo && <Logo />}
              {title}
            </h2>
            {body}
          </section>
        );
      })}
    </div>
  </article>
);

/** Every page of tupa.one except the home page. `first` is the language of the first picture. */
export const Page = ({ page, first = spoken }: { page: PageName; first?: () => Lang }) => {
  const lang = useSpoken(first);
  const { nav, hero, footer } = COPY[lang];
  const labels = { ...footer, docs: WORDS[lang].docs };
  const { tab } = isText(page) ? TEXTS[page][lang] : (page === 'i' ? IMPORT : LOST)[lang];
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
              value={isText(page) ? page : undefined}
              brand={<span className="berth" />}
              onValueChange={(next) => location.assign(pageHref(next))}
              labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
            />
            <a className="logo" href={homeHref()} aria-label="Tupa">
              <img src={LOGO} alt="" width="40" height="40" />
              <span>Tupa</span>
            </a>
          </>
        }
      >
        {isText(page) ? (
          <TextPage of={TEXTS[page][lang]} page={page} lang={lang} />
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
