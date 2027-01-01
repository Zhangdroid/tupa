import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import { pageScript } from '@tupa/account/react';
import account from '@tupa/account/styles.css?url';
import assistant from '@tupa/assistant/styles.css?url';
import shared from '@tupa/app-web/styles.css?url';
import controls from '@tupa/controls/styles.css?url';
import type { ReactNode } from 'react';
import { App } from '../app/root';
import own from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Photos' },
    ],
    scripts: [{ children: pageScript }],
    links: [
      ...[controls, account, assistant, shared, own].map((href) => ({ rel: 'stylesheet', href })),
      { rel: 'icon', type: 'image/svg+xml', href: '/photos/icon.svg' },
      { rel: 'apple-touch-icon', href: '/photos/icon-180.png' },
      { rel: 'manifest', href: '/photos/app.webmanifest' },
    ],
  }),
  shellComponent: Document,
  component: () => (
    <App>
      <Outlet />
    </App>
  ),
});

function Document({ children }: { children: ReactNode }) {
  return (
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
}
