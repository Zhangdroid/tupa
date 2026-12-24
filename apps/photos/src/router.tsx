import { createRouter } from '@tanstack/react-router';
import { BrokenPage } from '@tupa/account/react';
import { rememberWay } from '@tupa/app-web/app/back';
import { pageTransition } from '@tupa/controls';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  const router = createRouter({
    routeTree,
    basepath: '/photos',
    scrollRestoration: true,
    defaultViewTransition: pageTransition,
    defaultErrorComponent: BrokenPage,
  });
  rememberWay(router);
  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
