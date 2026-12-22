import { createRouter } from '@tanstack/react-router';
import { pageTransitionBy } from '@tupa/controls';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  return createRouter({
    routeTree,
    basepath: '/trip',
    scrollRestoration: true,
    // Ideas, money and the list are pages inside a trip.
    defaultViewTransition: pageTransitionBy(({ pathname, search }) => {
      const { view = 'plan' } = search as { view?: string };
      return view === 'plan' ? pathname : `${pathname}/${view}`;
    }),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
