import { createRootRoute, HeadContent, Outlet, Scripts, useNavigate } from '@tanstack/react-router';
import { isDemo } from '@tupa/account/demo';
import account from '@tupa/account/styles.css?url';
import { AccountProvider, pageScript, useSavedScheme } from '@tupa/account/react';
import { AssistantProvider } from '@tupa/assistant';
import assistant from '@tupa/assistant/styles.css?url';
import { Stage } from '@tupa/controls';
import controls from '@tupa/controls/styles.css?url';
import { type ReactNode, useEffect } from 'react';
import data from '../data/data.css?url';
import home from '../home.css?url';
// Pages load later, and their texts have to be known before the first language is fetched.
import '../messages';
import { DataDock } from '../uploads/dock';
import { useReadyLanguage } from '../preferences';

const Document = ({ children }: { children: ReactNode }) => (
  <html lang="en" suppressHydrationWarning>
    <head>
      <HeadContent />
    </head>
    <body>
      {children}
      <Scripts />
    </body>
  </html>
);

const Root = () => {
  const language = useReadyLanguage();
  useEffect(() => {
    if (language) document.documentElement.lang = language;
  }, [language]);
  useSavedScheme();
  const navigate = useNavigate();
  useEffect(() => {
    // Setting up, pairing and connecting need a server.
    if (isDemo && !/^\/(settings\/?)?$/.test(location.pathname))
      void navigate({ to: '/', replace: true });
  }, [navigate]);
  return (
    <AccountProvider language={language ?? 'en'}>
      <AssistantProvider>
        <Stage dock={<DataDock />}>{language && <Outlet />}</Stage>
      </AssistantProvider>
    </AccountProvider>
  );
};

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { title: 'Tupa' },
      { name: 'viewport', content: 'width=device-width,initial-scale=1,viewport-fit=cover' },
      { name: 'robots', content: 'noindex' },
    ],
    links: [
      { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/icon-180.png' },
      { rel: 'manifest', href: '/app.webmanifest' },
      { rel: 'stylesheet', href: controls },
      { rel: 'stylesheet', href: account },
      { rel: 'stylesheet', href: assistant },
      { rel: 'stylesheet', href: home },
      { rel: 'stylesheet', href: data },
    ],
    scripts: [{ children: pageScript }],
  }),
  shellComponent: Document,
  component: Root,
});
