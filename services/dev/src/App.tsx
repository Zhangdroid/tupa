import { Dock, Icon, Stage } from '@tupa/controls';
import { Berth, Logo, useInside } from '@tupa/controls/site';
import { Outlet, useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useState } from 'react';
import { LangContext, spoken, useCopy } from './content';
import { Footer, Page } from './pages/kit';
import { Search } from './pages/search';
import { arrive } from './travel';

const PLACES = ['start', 'api', 'guides', 'quality'] as const;
type Place = (typeof PLACES)[number];
/** Pages that belong to one in the navigation. */
const WITHIN: Record<string, Place> = {
  types: 'api',
  tools: 'api',
  features: 'quality',
  screens: 'quality',
  coverage: 'quality',
  runs: 'quality',
};

/** The address of the page that is shown. It changes together with the page, not before. */
export const useShown = () =>
  useRouterState({
    select: ({ matches }) => matches.at(-1)?.pathname.replace(/(.)\/$/, '$1') ?? '/',
  });

const Nav = ({ path }: { path: string }) => {
  const { nav, name, search } = useCopy();
  const [finding, setFinding] = useState(false);
  useInside();
  const { history } = useRouter();
  const [, first = ''] = path.split('/');
  const open = PLACES.find((place) => place === (WITHIN[first] ?? first));
  return (
    <>
      <Dock
        nativeLabels
        pages={[
          ...PLACES.map((place) => ({ value: place, label: nav[place], href: `/${place}` })),
          {
            value: 'find' as const,
            label: (
              <span className="find" role="img" aria-label={search.open}>
                <Icon name="search" />
              </span>
            ),
          },
        ]}
        value={open}
        brand={<Berth />}
        onValueChange={(place) => (place === 'find' ? setFinding(true) : history.push(`/${place}`))}
        labels={{ navigation: nav.label, add: '', close: '', undo: '' }}
      />
      <Logo href="/" src="/tupa.svg" label={name} after="Developer" />
      <Search open={finding} onOpenChange={setFinding} />
    </>
  );
};

export const Lost = () => {
  const { lost } = useCopy();
  return (
    <div data-area data-view>
      <Page title={lost.title}>
        <p>
          <a href="/">{lost.home}</a>
        </p>
      </Page>
    </div>
  );
};

/** Links are plain links, also those inside a guide. These two make the router follow them. */
const useLinks = () => {
  const router = useRouter();
  useEffect(() => {
    const ownLink = (event: Event) => {
      const link = event.target instanceof Element && event.target.closest('a');
      // Files, such as a picture in full size, have an ending.
      return link &&
        !link.target &&
        !link.hasAttribute('download') &&
        link.origin === location.origin &&
        !/\.\w+$/.test(link.pathname)
        ? link
        : undefined;
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = ownLink(event);
      // The browser itself goes to another part of the same page.
      if (!link || (link.pathname === location.pathname && link.hash)) return;
      event.preventDefault();
      if (link.pathname !== location.pathname) router.history.push(link.pathname + link.hash);
    };
    // Whoever points at a link will probably follow it, so its page is fetched already.
    const onPoint = (event: Event) => {
      const link = ownLink(event);
      if (link && link.pathname !== location.pathname)
        void router.preloadRoute({ to: link.pathname }).catch(() => {});
    };
    document.addEventListener('click', onClick);
    document.addEventListener('pointerover', onPoint);
    document.addEventListener('focusin', onPoint);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerover', onPoint);
      document.removeEventListener('focusin', onPoint);
    };
  }, [router]);
};

export const App = () => {
  const path = useShown();
  const [lang, setLang] = useState(spoken);
  useLinks();
  useLayoutEffect(() => arrive(path), [path]);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  }, [lang]);
  useEffect(() => {
    const onChange = () => setLang(spoken());
    addEventListener('languagechange', onChange);
    return () => removeEventListener('languagechange', onChange);
  }, []);
  return (
    <LangContext value={lang}>
      <Stage dock={<Nav path={path} />}>
        <Outlet />
        <Footer />
      </Stage>
    </LangContext>
  );
};
