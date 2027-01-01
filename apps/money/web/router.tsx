import { createRouter } from '@tanstack/react-router';
import { BrokenPage } from '@tupa/account/react';
import { leaveTrace } from '@tupa/app-web/app/back';
import { pageTransition } from '@tupa/controls';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  leaveTrace();
  return createRouter({
    routeTree,
    basepath: '/money',
    scrollRestoration: true,
    defaultViewTransition: pageTransition,
    defaultErrorComponent: BrokenPage,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
