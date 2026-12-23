import { Dock, Stage } from '@tupa/controls';
import { type ReactNode, useEffect, useState } from 'react';
import { api } from './built';
import { COPY, LangContext, spoken, useCopy } from './content';
import { Changes } from './pages/changes';
import { Coverage } from './pages/coverage';
import { Features } from './pages/features';
import { Flow } from './pages/flow';
import { GuidePage, Guides } from './pages/guides';
import { Home } from './pages/home';
import { Footer, Page } from './pages/kit';
import { Quality } from './pages/quality';
import { GroupPage, Reference, RequestPage, TypePage, Types } from './pages/reference';
import { RunPage, Runs } from './pages/runs';
import { Screens } from './pages/screens';
import { Search } from './pages/search';
import { Start } from './pages/start';
import { ToolsPage } from './pages/tools';
import { go, usePath } from './router';

const PLACES = ['start', 'api', 'tools', 'guides', 'quality'] as const;
type Place = (typeof PLACES)[number];
/** Pages that belong to one in the navigation. */
const WITHIN: Record<string, Place> = {
  types: 'api',
  features: 'quality',
  screens: 'quality',
  coverage: 'quality',
  runs: 'quality',
};

const Nav = ({ path }: { path: string }) => {
  const { nav, name } = useCopy();
  const [, first = ''] = path.split('/');
  const open = PLACES.find((place) => place === (WITHIN[first] ?? first));
  return (
    <>
      <Dock
        pages={PLACES.map((place) => ({ value: place, label: nav[place], href: `/${place}` }))}
        value={open}
        onValueChange={(place) => go(`/${place}`)}
        labels={{ navigation: nav.label, add: '', close: '', undo: '' }}
      />
      <a className="logo" href="/" aria-label={name}>
        <img src="/tupa.svg" alt="" width="40" height="40" />
        <span>Tupa</span>
      </a>
      <Search />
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
    if (place === 'start') return <Start />;
    if (place === 'api') return <Reference />;
    if (place === 'types') return <Types />;
    if (place === 'tools') return <ToolsPage />;
    if (place === 'changes') return <Changes />;
    if (place === 'quality') return <Quality />;
    if (place === 'features') return <Features />;
    if (place === 'screens') return <Screens />;
    if (place === 'coverage') return <Coverage />;
    if (place === 'runs') return <Runs />;
    if (place === 'guides') return <Guides />;
  }
  if (name && place === 'api') {
    const group = api.groups.find(({ slug }) => slug === rest[0]);
    const request = group?.requests.find(({ slug }) => slug === rest[1]);
    if (group && request) return <RequestPage key={name} group={group} request={request} />;
    if (group && !rest[1]) return <GroupPage group={group} />;
  }
  const type = place === 'types' && api.types.find(({ slug }) => slug === name)?.type;
  if (type) return <TypePage type={type} />;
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
