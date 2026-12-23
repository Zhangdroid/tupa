import { Dock, Stage } from '@tupa/controls';
import { type ReactNode, useEffect, useState } from 'react';
import { COPY, LangContext, spoken, useCopy } from './content';
import { Coverage } from './pages/coverage';
import { Features } from './pages/features';
import { Flow } from './pages/flow';
import { GuidePage, Guides } from './pages/guides';
import { Home } from './pages/home';
import { Footer, Page } from './pages/kit';
import { RunPage, Runs } from './pages/runs';
import { Screens } from './pages/screens';
import { go, usePath } from './router';

const PLACES = ['overview', 'features', 'screens', 'coverage', 'guides'] as const;
type Place = (typeof PLACES)[number];
const hrefOf = (place: Place) => (place === 'overview' ? '/' : `/${place}`);

const Nav = ({ path }: { path: string }) => {
  const { nav, name } = useCopy();
  const open = PLACES.find((place) => place === (path.split('/')[1] || 'overview'));
  return (
    <>
      <Dock
        pages={PLACES.map((place) => ({ value: place, label: nav[place], href: hrefOf(place) }))}
        value={open}
        onValueChange={(place) => go(hrefOf(place))}
        labels={{ navigation: nav.label, add: '', close: '', undo: '' }}
      />
      <a className="logo" href="/" aria-label={name}>
        <img src="/tupa.svg" alt="" width="40" height="40" />
        <span>Tupa</span>
      </a>
    </>
  );
};

const Lost = () => {
  const { lost } = useCopy();
  return (
    <Page title={lost.title}>
      <p>
        <a href="/">{lost.home}</a>
      </p>
    </Page>
  );
};

const show = (path: string): ReactNode => {
  const [, place = '', ...rest] = path.split('/');
  const name = decodeURIComponent(rest.join('/'));
  if (!name) {
    if (!place) return <Home />;
    if (place === 'features') return <Features />;
    if (place === 'screens') return <Screens />;
    if (place === 'coverage') return <Coverage />;
    if (place === 'runs') return <Runs />;
    if (place === 'guides') return <Guides />;
  }
  if (name && place === 'features') return <Flow key={name} id={name} />;
  if (name && place === 'runs') return <RunPage key={name} id={name} />;
  if (name && place === 'guides') return <GuidePage key={name} slug={name} />;
  return <Lost />;
};

export const App = () => {
  const path = usePath();
  const [lang, setLang] = useState(spoken);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    document.title = COPY[lang].name;
  }, [lang]);
  useEffect(() => {
    const onChange = () => setLang(spoken());
    addEventListener('languagechange', onChange);
    return () => removeEventListener('languagechange', onChange);
  }, []);
  return (
    <LangContext value={lang}>
      <Stage dock={<Nav path={path} />}>
        {show(path)}
        <Footer />
      </Stage>
    </LangContext>
  );
};
