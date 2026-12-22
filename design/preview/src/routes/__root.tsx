import { createRootRoute, HeadContent, Scripts } from '@tanstack/react-router';
import controls from '@tupa/controls/styles.css?url';
import type { ReactNode } from 'react';
import { messagesFor, readLanguage, useLanguage } from '../messages';
import preview from '../preview.css?url';

const Document = ({ children }: { children: ReactNode }) => (
  <html lang={useLanguage()}>
    <head>
      <HeadContent />
    </head>
    <body>
      {children}
      <Scripts />
    </body>
  </html>
);

export const Route = createRootRoute({
  validateSearch: readLanguage,
  head: ({ match }) => ({
    meta: [
      { charSet: 'utf-8' },
      { title: messagesFor(match.search.lang).title },
      { name: 'viewport', content: 'width=device-width,initial-scale=1' },
    ],
    links: [
      { rel: 'stylesheet', href: controls },
      { rel: 'stylesheet', href: preview },
    ],
  }),
  shellComponent: Document,
});
