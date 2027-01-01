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
    defaultViewTransition: {
      // Close already animated the return. A second page transition here
      // would flash the wall again. Browser Back still gets its usual fade.
      types: (change) =>
        document.querySelector('.ph-room[data-leaving]') ? false : pageTransition.types(change),
    },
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
