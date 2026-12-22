import { createRouter } from '@tanstack/react-router';
import { pageTransition } from '@tupa/controls';
import { routeTree } from './routeTree.gen';

export const getRouter = () =>
  createRouter({ routeTree, scrollRestoration: true, defaultViewTransition: pageTransition });

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
